package com.eclaroacademy.rapidscan

import android.content.ClipData
import android.content.Intent
import androidx.core.content.FileProvider
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File

class ApkShareModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "ApkShareModule"

  @ReactMethod
  fun shareInstalledApk(promise: Promise) {
    try {
      val sourcePath = reactContext.applicationInfo.sourceDir
      val sourceFile = File(sourcePath)
      if (!sourceFile.exists()) {
        promise.reject("APK_NOT_FOUND", "Installed APK file could not be located.")
        return
      }

      val shareDir = File(reactContext.cacheDir, "shared_apk")
      if (!shareDir.exists()) {
        shareDir.mkdirs()
      }

      val targetFile = File(shareDir, "Eclaro-Rapid-Scan.apk")
      if (!targetFile.exists() || targetFile.length() != sourceFile.length()) {
        sourceFile.copyTo(targetFile, overwrite = true)
      }

      val authority = "${reactContext.packageName}.apkshare.provider"
      val contentUri = FileProvider.getUriForFile(reactContext, authority, targetFile)

      val sendIntent = Intent(Intent.ACTION_SEND).apply {
        // Using "*/*" ensures Android Bluetooth, Quick Share, Nearby Share,
        // and file-transfer apps all appear in the system share sheet.
        type = "*/*"
        putExtra(Intent.EXTRA_STREAM, contentUri)
        putExtra(Intent.EXTRA_SUBJECT, "Eclaro Rapid Scan (.APK)")
        putExtra(
          Intent.EXTRA_TEXT,
          "Install Eclaro Rapid Scan on your Android phone, then sign in on the Settings tab."
        )
        clipData = ClipData.newUri(
          reactContext.contentResolver,
          "Eclaro-Rapid-Scan.apk",
          contentUri
        )
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      val chooser = Intent.createChooser(
        sendIntent,
        "Share Eclaro Rapid Scan (.APK) via Quick Share / Bluetooth"
      ).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      val activity = reactContext.currentActivity
      if (activity != null) {
        activity.startActivity(chooser)
      } else {
        reactContext.startActivity(chooser)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SHARE_APK_ERROR", e.message ?: "Failed to share APK.", e)
    }
  }
}

class ApkSharePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(ApkShareModule(reactContext))
  }

  override fun createViewManagers(
    reactContext: ReactApplicationContext
  ): List<ViewManager<*, *>> {
    return emptyList()
  }
}
