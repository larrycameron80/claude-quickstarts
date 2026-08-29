package com.quickstart.netlogger.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.quickstart.netlogger.privacy.AppPermissionInfo
import com.quickstart.netlogger.privacy.PermissionScanner
import com.quickstart.netlogger.privacy.SensitiveCategory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class PrivacyUiState(
    val loading: Boolean = false,
    val apps: List<AppPermissionInfo> = emptyList(),
    val includeSystem: Boolean = false,
    val filter: SensitiveCategory? = null,
)

class PrivacyViewModel(app: Application) : AndroidViewModel(app) {
    private val scanner = PermissionScanner(app)
    private val _state = MutableStateFlow(PrivacyUiState())
    val state: StateFlow<PrivacyUiState> = _state.asStateFlow()

    init {
        scan()
    }

    fun scan() {
        _state.value = _state.value.copy(loading = true)
        viewModelScope.launch {
            val apps = scanner.scan(includeSystemApps = _state.value.includeSystem)
            _state.value = _state.value.copy(loading = false, apps = apps)
        }
    }

    fun toggleSystem(include: Boolean) {
        _state.value = _state.value.copy(includeSystem = include)
        scan()
    }

    fun setFilter(category: SensitiveCategory?) {
        _state.value = _state.value.copy(filter = category)
    }

    fun visibleApps(): List<AppPermissionInfo> {
        val filter = _state.value.filter ?: return _state.value.apps
        return _state.value.apps.filter { filter in it.categories }
    }

    fun countFor(category: SensitiveCategory): Int =
        _state.value.apps.count { category in it.categories }
}
