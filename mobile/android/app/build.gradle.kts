import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Only tool/store.sh sets this. It names a file outside the repository with the key for Google Play (docs/PLAY_STORE.md).
val storeKey = System.getenv("MYSERLY_KEY")?.let { path -> Properties().apply { file(path).inputStream().use(::load) } to file(path).parentFile }

android {
    namespace = "com.tezztechnologies.myserly"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // Can't be changed once the app is in a store (ADR-029).
        applicationId = "com.tezztechnologies.myserly"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    // No phone uses these. They come with the reader of receipts and would make the app larger.
    packaging { jniLibs { excludes += listOf("lib/x86/**", "lib/x86_64/**") } }

    storeKey?.let { (key, folder) ->
        signingConfigs.create("store") {
            storeFile = folder.resolve(key.getProperty("storeFile"))
            storePassword = key.getProperty("storePassword")
            keyAlias = key.getProperty("keyAlias")
            keyPassword = key.getProperty("storePassword")
        }
    }

    buildTypes {
        release {
            // Without the key for the store, the app is only for testing.
            signingConfig = signingConfigs.getByName(if (storeKey == null) "debug" else "store")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    // Reads the text on receipts, on the phone itself (ADR-032).
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("androidx.core:core-ktx:1.16.0")
}
