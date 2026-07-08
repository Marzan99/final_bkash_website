package com.bkash.agent

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var etServerUrl: EditText
    private lateinit var etDeviceId: EditText
    private lateinit var etBkashNumber: EditText
    private lateinit var etJwtToken: EditText
    private lateinit var etWebhookSecret: EditText
    private lateinit var btnConnect: Button
    private lateinit var btnAccessibility: Button
    private lateinit var tvStatus: TextView

    private val PERMISSION_REQUEST_CODE = 101

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        etServerUrl = findViewById(R.id.etServerUrl)
        etDeviceId = findViewById(R.id.etDeviceId)
        etBkashNumber = findViewById(R.id.etBkashNumber)
        etJwtToken = findViewById(R.id.etJwtToken)
        etWebhookSecret = findViewById(R.id.etWebhookSecret)
        btnConnect = findViewById(R.id.btnConnect)
        btnAccessibility = findViewById(R.id.btnAccessibility)
        tvStatus = findViewById(R.id.tvStatus)

        // Prefill previously-saved values so the operator doesn't retype each launch
        // (and so the background service already has everything it needs).
        val savedPrefs = getSharedPreferences("AgentPrefs", MODE_PRIVATE)
        etServerUrl.setText(savedPrefs.getString("serverUrl", ""))
        etDeviceId.setText(savedPrefs.getString("deviceId", ""))
        etBkashNumber.setText(savedPrefs.getString("bkashNumber", ""))
        etJwtToken.setText(savedPrefs.getString("token", ""))
        etWebhookSecret.setText(savedPrefs.getString("webhookSecret", ""))

        requestRuntimePermissions()
        updateStatusUi(SocketManager.lastStatus)

        btnConnect.setOnClickListener {
            val url = etServerUrl.text.toString().trim()
            val deviceId = etDeviceId.text.toString().trim()
            val bkashNum = etBkashNumber.text.toString().trim()
            val token = etJwtToken.text.toString().trim()
            val webhookSecret = etWebhookSecret.text.toString().trim()

            if (url.isEmpty() || deviceId.isEmpty() || bkashNum.isEmpty() || token.isEmpty()) {
                Toast.makeText(this, "All fields are required", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }

            // Persist everything the background service + SmsReceiver need, and mark
            // the agent as enabled so it also auto-starts after reboot.
            getSharedPreferences("AgentPrefs", MODE_PRIVATE).edit().apply {
                putString("serverUrl", url)
                putString("deviceId", deviceId)
                putString("bkashNumber", bkashNum)
                putString("token", token)
                putString("webhookSecret", webhookSecret)
                putBoolean("serviceEnabled", true)
            }.apply()

            // Start the always-on foreground service (it owns the socket connection).
            AgentService.start(this)
            Toast.makeText(this, "Agent started — running in background", Toast.LENGTH_SHORT).show()

            // Ask the OS to stop dozing us, so the connection survives idle/lock.
            requestBatteryExemption()
        }

        btnAccessibility.setOnClickListener {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
    }

    override fun onResume() {
        super.onResume()
        // Reflect live connection status while the screen is open.
        SocketManager.uiStatusListener = { status -> runOnUiThread { updateStatusUi(status) } }
        updateStatusUi(SocketManager.lastStatus)
    }

    override fun onPause() {
        super.onPause()
        SocketManager.uiStatusListener = null
    }

    private fun updateStatusUi(status: String) {
        tvStatus.text = "Status: $status"
        tvStatus.setTextColor(
            if (status == "ONLINE") android.graphics.Color.GREEN else android.graphics.Color.RED
        )
    }

    /** Runtime permissions: SMS + Call, plus notifications on Android 13+. */
    private fun requestRuntimePermissions() {
        val wanted = mutableListOf(
            Manifest.permission.RECEIVE_SMS,
            Manifest.permission.READ_SMS,
            Manifest.permission.CALL_PHONE
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            wanted.add(Manifest.permission.POST_NOTIFICATIONS)
        }

        val needed = wanted.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (needed.isNotEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toTypedArray(), PERMISSION_REQUEST_CODE)
        }
    }

    /** Prompt to exempt the app from battery optimisation (Doze), if not already. */
    private fun requestBatteryExemption() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (pm.isIgnoringBatteryOptimizations(packageName)) return
        try {
            startActivity(
                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                    .setData(Uri.parse("package:$packageName"))
            )
        } catch (e: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: Exception) {}
        }
    }
}
