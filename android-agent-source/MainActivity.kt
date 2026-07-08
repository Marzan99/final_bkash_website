package com.bkash.agent

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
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
        btnConnect = findViewById(R.id.btnConnect)
        btnAccessibility = findViewById(R.id.btnAccessibility)
        tvStatus = findViewById(R.id.tvStatus)

        // Request Permissions
        requestPermissions()

        btnConnect.setOnClickListener {
            val url = etServerUrl.text.toString()
            val deviceId = etDeviceId.text.toString()
            val bkashNum = etBkashNumber.text.toString()
            val token = etJwtToken.text.toString()

            if (url.isEmpty() || deviceId.isEmpty() || bkashNum.isEmpty() || token.isEmpty()) {
                Toast.makeText(this, "All fields are required", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }

            // Save to SharedPreferences for Webhook access
            val prefs = getSharedPreferences("AgentPrefs", MODE_PRIVATE)
            prefs.edit().apply {
                putString("serverUrl", url)
                putString("deviceId", deviceId)
                putString("bkashNumber", bkashNum)
            }.apply()

            // Connect Socket
            SocketManager.connect(url, token, deviceId, bkashNum, this) { status ->
                runOnUiThread {
                    tvStatus.text = "Status: $status"
                    if (status == "ONLINE") {
                        tvStatus.setTextColor(android.graphics.Color.GREEN)
                    } else {
                        tvStatus.setTextColor(android.graphics.Color.RED)
                    }
                }
            }
        }

        btnAccessibility.setOnClickListener {
            val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            startActivity(intent)
        }
    }

    private fun requestPermissions() {
        val permissions = arrayOf(
            Manifest.permission.RECEIVE_SMS,
            Manifest.permission.READ_SMS,
            Manifest.permission.CALL_PHONE
        )

        val needed = permissions.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }

        if (needed.isNotEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toTypedArray(), PERMISSION_REQUEST_CODE)
        }
    }
}
