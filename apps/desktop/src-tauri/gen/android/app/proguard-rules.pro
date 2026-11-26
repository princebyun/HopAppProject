# Keep HOP Android plugin and Tauri bridge classes/methods from R8 shrinking/obfuscation.
-keep class com.planbyun.hop.** { *; }
-keepclassmembers class com.planbyun.hop.** { *; }
-keep class app.tauri.** { *; }
-keepclassmembers class app.tauri.** { *; }
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
