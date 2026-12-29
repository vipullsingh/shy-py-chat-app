package expo.modules.callservice

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JavaScript side of the call service: start and stop it, and report when the person takes an
 * ordinary phone call so the app can show "on hold".
 *
 * A phone call is detected from the system audio mode (MODE_IN_CALL), which needs no permission.
 * Android 12 and later tell us when the mode changes; older versions are asked every second
 * while a call is running.
 */
class CallServiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val handler = Handler(Looper.getMainLooper())
  private var watching = false
  private var onPhone = false
  private var modeListener: Any? = null // AudioManager.OnModeChangedListener on API 31+

  private val poll = object : Runnable {
    override fun run() {
      if (!watching) return
      report(audioManager().mode)
      handler.postDelayed(this, POLL_MS)
    }
  }

  private fun audioManager() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private fun report(mode: Int) {
    val now = mode == AudioManager.MODE_IN_CALL
    if (now == onPhone) return
    onPhone = now
    sendEvent(EVENT_PHONE_CALL, mapOf("active" to now))
  }

  private fun watch() {
    if (watching) return
    watching = true
    onPhone = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val listener = AudioManager.OnModeChangedListener { mode -> report(mode) }
      audioManager().addOnModeChangedListener(ContextCompat.getMainExecutor(context), listener)
      modeListener = listener
      report(audioManager().mode)
    } else {
      handler.post(poll)
    }
  }

  private fun unwatch() {
    if (!watching) return
    watching = false
    handler.removeCallbacks(poll)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (modeListener as? AudioManager.OnModeChangedListener)?.let { audioManager().removeOnModeChangedListener(it) }
    }
    modeListener = null
    onPhone = false
  }

  override fun definition() = ModuleDefinition {
    Name("ShyPyCallService")

    Events(EVENT_PHONE_CALL)

    // Starts the foreground service and the phone-call watch. Returns false when Android refused the service.
    Function("start") { title: String, text: String, channel: String ->
      watch()
      try {
        val intent = Intent(context, CallService::class.java)
          .putExtra(CallService.EXTRA_TITLE, title)
          .putExtra(CallService.EXTRA_TEXT, text)
          .putExtra(CallService.EXTRA_CHANNEL, channel)
        ContextCompat.startForegroundService(context, intent)
        true
      } catch (e: Exception) {
        false
      }
    }

    Function("stop") {
      unwatch()
      try {
        context.stopService(Intent(context, CallService::class.java))
      } catch (e: Exception) {
        // Not running.
      }
    }

    OnDestroy {
      unwatch()
    }
  }

  companion object {
    private const val EVENT_PHONE_CALL = "onPhoneCall"
    private const val POLL_MS = 1000L
  }
}
