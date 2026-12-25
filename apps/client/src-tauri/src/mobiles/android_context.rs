//! `ndk_context` must be set before the splash screen or any audio code reads it,
//! and neither tao nor wry does that for us.
use jni::{JNIEnv, objects::JObject};
use std::sync::Once;

static INIT: Once = Once::new();

#[unsafe(no_mangle)]
pub extern "system" fn Java_in_quantrinity_quantchat_MainActivity_initNdkContext(env: JNIEnv, activity: JObject) {
    INIT.call_once(|| match (env.get_java_vm(), env.new_global_ref(&activity)) {
        (Ok(vm), Ok(global)) => {
            unsafe {
                ndk_context::initialize_android_context(
                    vm.get_java_vm_pointer().cast(),
                    global.as_obj().as_raw().cast(),
                );
            }
            // The pointer is used for the whole life of the process
            std::mem::forget(global);
        }
        _ => tracing::error!("failed to initialise the Android context"),
    });
}
