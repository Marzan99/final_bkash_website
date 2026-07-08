# bKash Agent Android Setup Instructions

Since Android Studio takes some time to download and install (it's a heavy software), I have prepared the **source code files** for your automation app here in this folder.

Once you have installed Android Studio, follow these steps to build your custom bKash Agent app:

## Step 1: Create a New Project
1. Open Android Studio.
2. Click **New Project**.
3. Select **Empty Views Activity** (Do NOT select Jetpack Compose for this).
4. Click Next.
5. Set Name: `bKash Agent`
6. Set Package name: `com.bkash.agent` (This is very important!)
7. Language: **Kotlin**
8. Minimum SDK: **API 24 (Android 7.0)**
9. Click **Finish**. Wait for it to build the initial structure.

## Step 2: Add Dependencies
Open `app/build.gradle.kts` (the one that says "Module :app") and add these lines inside the `dependencies { ... }` block:

```kotlin
    // Socket.io for connecting to our Node.js Master Server
    implementation("io.socket:socket.io-client:2.1.0")
    
    // OkHttp for Webhooks
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    
    // Coroutines for background tasks
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
```
Click **Sync Now** at the top right of Android Studio.

## Step 3: Copy the Source Code
Now, copy the code from the files I have generated in this folder into your Android Studio project:

1. Replace your `AndroidManifest.xml` with the one from this folder (`android-agent-source/AndroidManifest.xml`).
2. Go to `app/src/main/res/layout/activity_main.xml` and replace its code with the one I provide.
3. In `app/src/main/java/com/bkash/agent/`, paste the following Kotlin files from this folder:
   - `MainActivity.kt` (Replace the existing one)
   - `SocketManager.kt`
   - `SmsReceiver.kt`
   - `UssdAccessibilityService.kt`
4. Right-click on `app/src/main/res/`, choose **New -> Directory**, name it `xml`.
5. Right-click on the new `xml` folder, choose **New -> XML Resource File**, name it `accessibility_service_config.xml`, and paste its code.

## Step 4: Build and Install on Phone
1. Connect your Android phone via USB cable.
2. Enable **Developer Options** and **USB Debugging** on your phone.
3. Click the green **Run (Play) button** ▶️ at the top of Android Studio.
4. The app will install on your phone!

Read the individual files in this folder for the exact code.
