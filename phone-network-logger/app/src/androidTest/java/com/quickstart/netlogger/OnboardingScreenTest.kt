package com.quickstart.netlogger

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.quickstart.netlogger.ui.OnboardingScreen
import com.quickstart.netlogger.ui.theme.NetLoggerTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Compose UI smoke test for the first-run onboarding screen. */
@RunWith(AndroidJUnit4::class)
class OnboardingScreenTest {

    @get:Rule val compose = createComposeRule()

    @Test fun rendersKeyPointsAndCompletes() {
        var completed = false
        compose.setContent {
            NetLoggerTheme {
                OnboardingScreen(onDone = { completed = true })
            }
        }

        compose.onNodeWithText("Network Logger").assertIsDisplayed()
        compose.onNodeWithText("Block trackers").assertIsDisplayed()
        compose.onNodeWithText("Get started").assertIsDisplayed().performClick()

        assertTrue("tapping Get started dismisses onboarding", completed)
    }
}
