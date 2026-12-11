# Add project specific ProGuard rules here.
# Keep WebView JS bridge methods intact if minifyEnabled is ever turned on
-keepclassmembers class com.fieldsurvey.s5.MainActivity$AndroidS5Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
