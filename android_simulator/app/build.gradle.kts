plugins {
    alias(libs.plugins.android.application)
}

android {
    namespace = "com.bkash.agent"
    compileSdk {
        version = release(36) {
            minorApiLevel = 1
        }
    }

    defaultConfig {
        applicationId = "com.bkash.agent"
        minSdk = 24
        targetSdk = 36
        versionCode = 2
        versionName = "1.1"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        create("release") {
            // Self-signed release key generated with keytool. For a private,
            // sideloaded app this is bundled so the release APK can be rebuilt
            // anywhere. Rotate/secure it before any public distribution.
            storeFile = file("bkash-agent-release.jks")
            storePassword = "bkashAgent2026"
            keyAlias = "bkashagent"
            keyPassword = "bkashAgent2026"
            // Sign with all schemes so the APK installs cleanly on the widest range
            // of devices/installers when shared via file-transfer apps.
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
            optimization {
                enable = false
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
}

dependencies {
    implementation(libs.androidx.activity.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.constraintlayout)
    implementation(libs.androidx.core.ktx)
    implementation(libs.material)
    testImplementation(libs.junit)
    androidTestImplementation(libs.androidx.espresso.core)
    // Socket.io for connecting to our Node.js Master Server
    implementation("io.socket:socket.io-client:2.1.0")

    // OkHttp for Webhooks
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // Coroutines for background tasks
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
    androidTestImplementation(libs.androidx.junit)
}