// Single-threaded WASM bridge for Referat. Each worker owns a fresh instance.
// JS fills Rust-owned buffers before each operation and copies out the text.
use std::cell::RefCell;
use tinyasr::{Files, Models, Transcription};

#[derive(Default)]
struct Lab {
    asr: Vec<u8>,
    vad: Vec<u8>,
    audio: Vec<f32>,
    phrases: Vec<u8>,
    models: Option<Models>,
    output: String,
}

thread_local! { static LAB: RefCell<Lab> = RefCell::default(); }

#[unsafe(no_mangle)]
pub extern "C" fn buffer(kind: u32, length: usize) -> *mut u8 {
    LAB.with_borrow_mut(|state| {
        let bytes = match kind {
            0 => &mut state.asr,
            1 => &mut state.vad,
            2 => &mut state.phrases,
            _ => return std::ptr::null_mut(),
        };
        bytes.resize(length, 0);
        bytes.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn audio(frames: usize) -> *mut f32 {
    LAB.with_borrow_mut(|state| {
        state.audio.resize(frames, 0.0);
        state.audio.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn load() -> bool {
    LAB.with_borrow_mut(|s| {
        s.models = Models::load(Files { asr: &s.asr, vad: &s.vad }).ok();
        s.asr = Vec::new();
        s.vad = Vec::new();
        s.models.is_some()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn decode(swedish: bool, beam: usize, score: f32) -> i32 {
    LAB.with_borrow_mut(|s| {
        let Some(model) = s.models.as_ref() else { return -1 };
        let lang = if swedish { "sv" } else { "en" };
        let Ok(mut pass) = Transcription::new(model, lang, beam) else { return -1 };
        if !s.phrases.is_empty() {
            let Ok(text) = std::str::from_utf8(&s.phrases) else { return -1 };
            pass.set_context_phrases(&text.lines().collect::<Vec<_>>(), score);
        }
        s.output.clear();
        pass.push(&s.audio);
        pass.finish();
        for word in pass.flatten() {
            if !s.output.is_empty() && !word.join {
                s.output.push(' ');
            }
            s.output.push_str(&word.text);
        }
        s.output.len() as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const u8 {
    LAB.with_borrow(|s| s.output.as_ptr())
}
