plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val myAlexaRoot = file("../..")
val webDir = myAlexaRoot.resolve("web")
val uiAssetsDir = layout.buildDirectory.dir("generated/ui_assets")

val bundleWebUi by tasks.registering(Sync::class) {
    description = "Copy MyAlexa web UI assets into APK assets/"
    from(webDir) {
        include("preview.html", "manifest.json", "spv-logo.svg")
    }
    into(uiAssetsDir)
}

android {
    namespace = "app.myalexa.android"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.myalexa.android"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    sourceSets {
        getByName("main") {
            assets.srcDir(uiAssetsDir)
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

tasks.named("preBuild").configure {
    dependsOn(bundleWebUi)
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
}
