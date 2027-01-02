package com.jobhunt.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.jobhunt.app.data.Api
import com.jobhunt.app.data.ApiException
import com.jobhunt.app.data.Connection
import com.jobhunt.app.data.cleanAddress
import com.jobhunt.app.data.readPairing
import kotlinx.coroutines.launch

@Composable fun Connect(onConnected: (Connection) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var address by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun connect(c: Connection) {
        busy = true; error = null
        scope.launch {
            try { Api(c).check(); onConnected(c) } catch (e: ApiException) { error = e.message }
            busy = false
        }
    }
    fun scan() {
        error = null
        val failed = "The scanner couldn’t open. Type the address and code instead."
        try { GmsBarcodeScanning.getClient(context, GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build()).startScan()
            .addOnSuccessListener { found -> readPairing(found.rawValue.orEmpty())?.let { address = it.url; code = it.code; connect(it) } ?: run { error = "That isn’t a JobHunt code. Use the one in Settings, Phone." } }
            .addOnFailureListener { error = failed }
        } catch (_: RuntimeException) { error = failed } // phones without Google Play services
    }

    Column(Modifier.fillMaxSize().background(Ink.ivory).systemBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(24.dp, 28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = 460.dp).fillMaxWidth(), Arrangement.spacedBy(16.dp)) {
            Logo()
            Gap(8)
            Text("Connect to your computer", style = MaterialTheme.typography.displaySmall)
            Text("JobHunt runs on your own computer. This app shows the same jobs, resumes and tracker on your phone.", color = Ink.grey, style = MaterialTheme.typography.bodyLarge)
            Panel("On your computer") {
                listOf("Open JobHunt and go to Settings, then Phone.", "Choose Connect a phone.", "Keep both on the same Wi-Fi.").forEachIndexed { i, t -> Text("${i + 1}. $t") }
            }
            error?.let { Notice(it, Ink.red, Ink.redWash) }
            Primary("Scan the code", Modifier.fillMaxWidth(), !busy) { scan() }
            Gap(4)
            Text("Or type it in", style = MaterialTheme.typography.titleMedium)
            OutlinedTextField(address, { address = it }, Modifier.fillMaxWidth(), label = { Text("Address") }, placeholder = { Text("192.168.1.5:8000") }, singleLine = true, keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next))
            OutlinedTextField(code, { code = it }, Modifier.fillMaxWidth(), label = { Text("Code") }, singleLine = true, keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done))
            Secondary(if (busy) "Connecting…" else "Connect", Modifier.fillMaxWidth(), !busy && address.isNotBlank() && code.isNotBlank()) {
                val url = cleanAddress(address)
                if (url == null) error = "Check the address. It looks like 192.168.1.5:8000." else connect(Connection(url, code.trim()))
            }
        }
    }
}
