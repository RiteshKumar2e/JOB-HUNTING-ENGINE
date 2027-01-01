package com.jobhunt.app

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.jobhunt.app.data.ConnectionStore
import com.jobhunt.app.ui.Connect
import com.jobhunt.app.ui.Home
import com.jobhunt.app.ui.JobHuntTheme

class MainActivity : ComponentActivity() {
    /** Text or a link shared from another app, waiting to be saved as a job. */
    private var shared by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT), SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT))
        if (savedInstanceState == null) take(intent)
        val store = ConnectionStore(this)
        setContent {
            JobHuntTheme {
                var connection by remember { mutableStateOf(store.load()) }
                val c = connection
                if (c == null) Connect { store.save(it); connection = it }
                else Home(c, shared, { shared = null }) { store.save(null); connection = null }
            }
        }
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); take(intent) }
    private fun take(intent: Intent?) { if (intent?.action == Intent.ACTION_SEND) shared = intent.getStringExtra(Intent.EXTRA_TEXT) }
}
