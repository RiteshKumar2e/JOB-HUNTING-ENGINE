# The QR scanner (ML Kit) makes these by reflection. Its own rule keeps the classes but not their
# constructors, which newer versions of R8 then remove, and opening the scanner closes the app.
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }
