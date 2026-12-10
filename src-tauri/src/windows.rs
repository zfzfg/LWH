//! Window creation and window-state persistence.
//!
//! Windows are built in Rust (not in `tauri.conf.json`) so the portable webview
//! profile directory can be set (plan S02) and the main window bounds restored.

use std::sync::Mutex;
use std::sync::atomic::Ordering;
use std::time::Duration;

use tauri::{
    AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window,
};

use crate::state::AppState;
use crate::storage::settings::WindowState;

/// Label of the main window.
pub const MAIN: &str = "main";
/// Label of the settings window.
pub const SETTINGS: &str = "settings";
/// Label of the stage window (karaoke on a second screen, plan D23/S08).
pub const STAGE: &str = "stage";

/// Default and minimum size of the main window (plan §3.3).
const MAIN_SIZE: (f64, f64) = (1280.0, 800.0);
const MAIN_MIN_SIZE: (f64, f64) = (960.0, 640.0);
/// Size of the settings window at 100 % interface size (CSS px).
const SETTINGS_SIZE: (f64, f64) = (760.0, 560.0);
/// Minimum size of the settings window (logical px at 100 % interface size).
const SETTINGS_MIN_SIZE: (f64, f64) = (560.0, 420.0);
/// Share of the screen's work area the settings window may cover at most.
const SETTINGS_MAX_SCREEN_SHARE: f64 = 0.92;
/// Default and minimum size of the stage window.
const STAGE_SIZE: (f64, f64) = (1024.0, 640.0);
const STAGE_MIN_SIZE: (f64, f64) = (480.0, 320.0);
/// Background of the stage window (`--lwh-stage-bg`): no white flash on open.
const STAGE_BACKGROUND: tauri::window::Color = tauri::window::Color(0x0e, 0x0d, 0x10, 0xff);
/// Windows start hidden and are shown by the frontend once painted; this is the
/// safety net if the frontend never reports in.
const SHOW_FALLBACK: Duration = Duration::from_secs(6);

/// Last known non-maximized bounds of a window (logical px).
#[derive(Debug, Default)]
pub struct BoundsSlot(Mutex<Option<WindowState>>);

impl BoundsSlot {
    fn set(&self, state: WindowState) {
        *self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(state);
    }

    fn get(&self) -> Option<WindowState> {
        *self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

/// Last known non-maximized bounds of the main window.
#[derive(Debug, Default)]
pub struct MainWindowBounds(BoundsSlot);

/// Last known non-maximized bounds of the stage window (B21).
#[derive(Debug, Default)]
pub struct StageWindowBounds(BoundsSlot);

/// Last known non-maximized bounds of the settings window.
#[derive(Debug, Default)]
pub struct SettingsWindowBounds(BoundsSlot);

/// A monitor rectangle in logical pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LogicalRect {
    /// Left edge.
    pub x: f64,
    /// Top edge.
    pub y: f64,
    /// Width.
    pub width: f64,
    /// Height.
    pub height: f64,
}

/// Whether enough of a window at `state` would be on one of `monitors` to grab
/// its title bar (at least 100 × 40 px of the top strip visible).
pub fn is_reachable(state: &WindowState, monitors: &[LogicalRect]) -> bool {
    const GRAB_W: f64 = 100.0;
    const GRAB_H: f64 = 40.0;
    monitors.iter().any(|m| {
        let overlap_x = (state.x + state.width).min(m.x + m.width) - state.x.max(m.x);
        let overlap_y = (state.y + GRAB_H).min(m.y + m.height) - state.y.max(m.y);
        overlap_x >= GRAB_W && overlap_y >= GRAB_H
    })
}

fn monitor_rects<R: Runtime>(app: &AppHandle<R>) -> Vec<LogicalRect> {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let scale = m.scale_factor();
            let pos = m.position().to_logical::<f64>(scale);
            let size = m.size().to_logical::<f64>(scale);
            LogicalRect {
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect()
}

fn base_builder<'a, R: Runtime>(
    app: &'a AppHandle<R>,
    label: &str,
) -> WebviewWindowBuilder<'a, R, AppHandle<R>> {
    let state = app.state::<AppState>();
    let mut builder = WebviewWindowBuilder::new(app, label, WebviewUrl::default())
        .title("LWH")
        .visible(false)
        // Reloading (F5, Ctrl+R) or the browser's find bar would lose app state.
        .browser_accelerator_keys(cfg!(debug_assertions));
    if let Some(dir) = &state.paths.webview {
        builder = builder.data_directory(dir.clone());
    }
    builder
}

fn show_later<R: Runtime>(window: &WebviewWindow<R>) {
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(SHOW_FALLBACK);
        if !window.is_visible().unwrap_or(true) {
            log::warn!(
                "window `{}` did not report ready in time, showing it anyway",
                window.label()
            );
            let _ = window.show();
        }
    });
}

/// Creates the main window, restoring its last bounds if they are still on screen.
pub fn create_main_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<WebviewWindow<R>> {
    let state = app.state::<AppState>();
    let settings = state.settings.get();
    let saved = settings
        .window_state
        .filter(|ws| is_reachable(ws, &monitor_rects(app)));

    let mut builder = base_builder(app, MAIN)
        .min_inner_size(MAIN_MIN_SIZE.0, MAIN_MIN_SIZE.1)
        .resizable(true);
    builder = match saved {
        Some(ws) => builder
            .inner_size(
                ws.width.max(MAIN_MIN_SIZE.0),
                ws.height.max(MAIN_MIN_SIZE.1),
            )
            .position(ws.x, ws.y),
        None => builder.inner_size(MAIN_SIZE.0, MAIN_SIZE.1).center(),
    };

    #[cfg(target_os = "macos")]
    {
        // Overlay title bar: the 44-px toolbar hosts the traffic lights (plan §3.2).
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(16.0, 18.0));
    }

    let window = builder.build()?;
    if let Some(ws) = saved {
        restore_outer_size(&window, ws);
    }
    if saved.is_some_and(|ws| ws.maximized) {
        let _ = window.maximize();
    }
    if let Some(ws) = saved {
        app.state::<MainWindowBounds>().0.set(ws);
    }
    apply_zoom(&window, settings.ui_scale);
    show_later(&window);
    Ok(window)
}

/// Sets the window so that its *outer* size matches the saved bounds (the
/// builder only takes inner sizes). The window is still hidden, so nothing jumps.
fn restore_outer_size<R: Runtime>(window: &WebviewWindow<R>, ws: WindowState) {
    restore_outer_size_min(window, ws, MAIN_MIN_SIZE);
}

fn restore_outer_size_min<R: Runtime>(
    window: &WebviewWindow<R>,
    ws: WindowState,
    min_size: (f64, f64),
) {
    let (Ok(scale), Ok(outer), Ok(inner)) = (
        window.scale_factor(),
        window.outer_size(),
        window.inner_size(),
    ) else {
        return;
    };
    let outer = outer.to_logical::<f64>(scale);
    let inner = inner.to_logical::<f64>(scale);
    let frame_w = (outer.width - inner.width).max(0.0);
    let frame_h = (outer.height - inner.height).max(0.0);
    let size = tauri::LogicalSize::new(
        (ws.width - frame_w).max(min_size.0),
        (ws.height - frame_h).max(min_size.1),
    );
    if let Err(err) = window.set_size(size) {
        log::warn!("could not restore window size: {err}");
    }
}

/// Opens the settings window or focuses it if it is already open.
pub fn open_settings_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if let Some(existing) = app.get_webview_window(SETTINGS) {
        let _ = existing.unminimize();
        existing.show()?;
        return existing.set_focus();
    }
    let settings = app.state::<AppState>().settings.get();
    let scale = settings.ui_scale;
    // Reopen with the bounds the user last chose (size and screen); the
    // window is freely resizable, minimizable and maximizable.
    let saved = settings
        .settings_window_state
        .filter(|ws| is_reachable(ws, &monitor_rects(app)));
    let mut builder = base_builder(app, SETTINGS)
        .min_inner_size(SETTINGS_MIN_SIZE.0, SETTINGS_MIN_SIZE.1)
        .resizable(true)
        .maximizable(true);
    builder = match saved {
        Some(ws) => builder
            .inner_size(
                ws.width.max(SETTINGS_MIN_SIZE.0),
                ws.height.max(SETTINGS_MIN_SIZE.1),
            )
            .position(ws.x, ws.y),
        None => {
            let (width, height) = settings_window_size(scale, work_area_of_main(app));
            builder.inner_size(width, height).center()
        }
    };
    #[cfg(not(target_os = "macos"))]
    {
        // Owned by the main window on Windows/Linux: stays above it, no extra taskbar entry.
        if let Some(main) = app.get_webview_window(MAIN) {
            builder = builder.parent(&main)?;
        }
    }
    let window = builder.build()?;
    if let Some(ws) = saved {
        restore_outer_size_min(&window, ws, SETTINGS_MIN_SIZE);
        app.state::<SettingsWindowBounds>().0.set(ws);
        if ws.maximized {
            let _ = window.maximize();
        }
    }
    apply_zoom(&window, scale);
    show_later(&window);
    Ok(())
}

/// Opens the stage window or focuses it. A normal top-level window (own
/// taskbar entry, no menu) so it can live on a second screen and go full
/// screen through the system (plan D23).
pub fn open_stage_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if let Some(existing) = app.get_webview_window(STAGE) {
        let _ = existing.unminimize();
        existing.show()?;
        return existing.set_focus();
    }
    let settings = app.state::<AppState>().settings.get();
    // Reopen where it was last time (e.g. on the booth screen, B21) if that
    // monitor is still connected; otherwise centered.
    let saved = settings
        .stage_window_state
        .filter(|ws| is_reachable(ws, &monitor_rects(app)));
    let mut builder = base_builder(app, STAGE)
        .min_inner_size(STAGE_MIN_SIZE.0, STAGE_MIN_SIZE.1)
        .resizable(true)
        .background_color(STAGE_BACKGROUND)
        .theme(Some(tauri::Theme::Dark));
    builder = match saved {
        Some(ws) => builder
            .inner_size(
                ws.width.max(STAGE_MIN_SIZE.0),
                ws.height.max(STAGE_MIN_SIZE.1),
            )
            .position(ws.x, ws.y),
        None => builder.inner_size(STAGE_SIZE.0, STAGE_SIZE.1).center(),
    };
    let window = builder.build()?;
    if let Some(ws) = saved {
        restore_outer_size_min(&window, ws, STAGE_MIN_SIZE);
        app.state::<StageWindowBounds>().0.set(ws);
        if ws.maximized {
            let _ = window.maximize();
        }
    }
    apply_zoom(&window, settings.ui_scale);
    show_later(&window);
    Ok(())
}

/// Applies the interface scale (plan §3.9: 100–200 %) as webview zoom.
pub fn apply_zoom<R: Runtime>(window: &WebviewWindow<R>, percent: u32) {
    if let Err(err) = window.set_zoom(f64::from(percent) / 100.0) {
        log::warn!("could not set zoom on `{}`: {err}", window.label());
    }
}

/// Applies the interface scale to every open window. The settings window
/// keeps the size the user chose; only its content scales (it scrolls when
/// the window is smaller than the layout at that scale).
pub fn apply_zoom_all<R: Runtime>(app: &AppHandle<R>, percent: u32) {
    for window in app.webview_windows().values() {
        apply_zoom(window, percent);
    }
}

/// Default inner size of the settings window (logical px) for an interface
/// scale: the 760 × 560 layout times the zoom, clamped to the screen's work
/// area (logical px) so the window never leaves a small screen, and never
/// below the window's minimum size.
pub fn settings_window_size(percent: u32, work_area: Option<(f64, f64)>) -> (f64, f64) {
    let zoom = f64::from(percent.clamp(100, 200)) / 100.0;
    let (mut width, mut height) = (SETTINGS_SIZE.0 * zoom, SETTINGS_SIZE.1 * zoom);
    if let Some((area_w, area_h)) = work_area {
        width = width.min((area_w * SETTINGS_MAX_SCREEN_SHARE).max(SETTINGS_MIN_SIZE.0));
        height = height.min((area_h * SETTINGS_MAX_SCREEN_SHARE).max(SETTINGS_MIN_SIZE.1));
    }
    (width.round(), height.round())
}

/// Work area (logical px) of the screen the main window is on.
fn work_area_of_main<R: Runtime>(app: &AppHandle<R>) -> Option<(f64, f64)> {
    let window = app.get_webview_window(MAIN)?;
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())?;
    let area = monitor
        .work_area()
        .size
        .to_logical::<f64>(monitor.scale_factor());
    Some((area.width, area.height))
}

fn current_bounds<R: Runtime>(window: &WebviewWindow<R>) -> Option<WindowState> {
    if window.is_maximized().unwrap_or(false)
        || window.is_minimized().unwrap_or(false)
        || window.is_fullscreen().unwrap_or(false)
    {
        return None;
    }
    let scale = window.scale_factor().ok()?;
    let pos = window.outer_position().ok()?.to_logical::<f64>(scale);
    // Outer size: on Windows the menu bar is added later by the frontend and
    // shrinks the inner area, so the inner size would drift every session.
    let size = window.outer_size().ok()?.to_logical::<f64>(scale);
    Some(WindowState {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        maximized: false,
    })
}

/// Event emitted when closing/quitting is blocked by unsaved project changes (S09).
pub const CLOSE_REQUESTED_EVENT: &str = "app://close-requested";

/// Persists the main window bounds if available.
pub fn save_main_window_state<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(MAIN) else {
        return;
    };
    let maximized = window.is_maximized().unwrap_or(false);
    if let Some(bounds) = app
        .state::<MainWindowBounds>()
        .0
        .get()
        .or_else(|| current_bounds(&window))
    {
        let state = WindowState {
            maximized,
            ..bounds
        };
        if let Err(err) = app.state::<AppState>().settings.set_window_state(state) {
            log::error!("could not save window state: {err}");
        }
    }
}

/// Persists the stage window bounds (B21).
fn save_stage_window_state<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(STAGE) else {
        return;
    };
    let maximized = window.is_maximized().unwrap_or(false);
    if let Some(bounds) = app
        .state::<StageWindowBounds>()
        .0
        .get()
        .or_else(|| current_bounds(&window))
    {
        let state = WindowState {
            maximized,
            ..bounds
        };
        if let Err(err) = app
            .state::<AppState>()
            .settings
            .set_stage_window_state(state)
        {
            log::error!("could not save stage window state: {err}");
        }
    }
}

/// Persists the settings window bounds.
fn save_settings_window_state<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window(SETTINGS) else {
        return;
    };
    let maximized = window.is_maximized().unwrap_or(false);
    if let Some(bounds) = app
        .state::<SettingsWindowBounds>()
        .0
        .get()
        .or_else(|| current_bounds(&window))
    {
        let state = WindowState {
            maximized,
            ..bounds
        };
        if let Err(err) = app
            .state::<AppState>()
            .settings
            .set_settings_window_state(state)
        {
            log::error!("could not save settings window state: {err}");
        }
    }
}

/// Window event hook for the settings window: tracks and persists its bounds.
fn on_settings_window_event<R: Runtime>(window: &Window<R>, event: &tauri::WindowEvent) {
    let app = window.app_handle();
    match event {
        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
            if let Some(webwin) = app.get_webview_window(SETTINGS)
                && let Some(bounds) = current_bounds(&webwin)
            {
                app.state::<SettingsWindowBounds>().0.set(bounds);
            }
        }
        tauri::WindowEvent::CloseRequested { .. } => save_settings_window_state(app),
        _ => {}
    }
}

/// Window event hook for the stage window: tracks and persists its bounds.
fn on_stage_window_event<R: Runtime>(window: &Window<R>, event: &tauri::WindowEvent) {
    let app = window.app_handle();
    match event {
        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
            if let Some(webwin) = app.get_webview_window(STAGE)
                && let Some(bounds) = current_bounds(&webwin)
            {
                app.state::<StageWindowBounds>().0.set(bounds);
            }
        }
        tauri::WindowEvent::CloseRequested { .. } => save_stage_window_state(app),
        _ => {}
    }
}

/// Brings the main window to the front and asks the UI to confirm unsaved changes.
pub fn request_main_close_prompt<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        if let Err(err) = window.emit(CLOSE_REQUESTED_EVENT, ()) {
            log::warn!("could not emit close-requested prompt: {err}");
        }
    }
}

/// Window event hook: tracks the main window bounds, guards unsaved changes on
/// close, persists bounds and quits the app when the main window is gone.
pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &tauri::WindowEvent) {
    if window.label() == STAGE {
        on_stage_window_event(window, event);
        return;
    }
    if window.label() == SETTINGS {
        on_settings_window_event(window, event);
        return;
    }
    if window.label() != MAIN {
        return;
    }
    let app = window.app_handle();
    match event {
        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
            if let Some(webwin) = app.get_webview_window(MAIN)
                && let Some(bounds) = current_bounds(&webwin)
            {
                app.state::<MainWindowBounds>().0.set(bounds);
            }
        }
        tauri::WindowEvent::CloseRequested { api, .. } => {
            let state = app.state::<AppState>();
            if state.dirty.load(Ordering::Relaxed) && !state.allow_exit.load(Ordering::Relaxed) {
                api.prevent_close();
                request_main_close_prompt(app);
                return;
            }
            save_main_window_state(app);
            // Quitting closes the stage window without its own close event.
            save_stage_window_state(app);
            save_settings_window_state(app);
        }
        tauri::WindowEvent::Destroyed => {
            // The settings window must not keep the process alive on its own.
            app.exit(0);
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_window_grows_with_the_interface_scale() {
        assert_eq!(settings_window_size(100, None), (760.0, 560.0));
        assert_eq!(settings_window_size(150, None), (1140.0, 840.0));
        assert_eq!(
            settings_window_size(200, Some((1920.0, 1040.0))),
            (1520.0, 957.0)
        );
        // Out-of-range scales are clamped like the setting itself.
        assert_eq!(settings_window_size(50, None), (760.0, 560.0));
    }

    #[test]
    fn settings_window_stays_on_small_screens() {
        // 1366 × 728 work area at 200 %: clamped to 92 %, content scrolls.
        let (w, h) = settings_window_size(200, Some((1366.0, 728.0)));
        assert_eq!((w, h), (1257.0, 670.0));
        // Never smaller than the window minimum, even on tiny screens.
        assert_eq!(
            settings_window_size(200, Some((600.0, 400.0))),
            (560.0, 420.0)
        );
    }

    fn ws(x: f64, y: f64) -> WindowState {
        WindowState {
            x,
            y,
            width: 1280.0,
            height: 800.0,
            maximized: false,
        }
    }

    const FULL_HD: LogicalRect = LogicalRect {
        x: 0.0,
        y: 0.0,
        width: 1920.0,
        height: 1080.0,
    };

    #[test]
    fn window_on_primary_monitor_is_reachable() {
        assert!(is_reachable(&ws(100.0, 100.0), &[FULL_HD]));
    }

    #[test]
    fn window_on_disconnected_monitor_is_not_reachable() {
        assert!(!is_reachable(&ws(2500.0, 100.0), &[FULL_HD]));
        assert!(!is_reachable(&ws(100.0, -500.0), &[FULL_HD]));
    }

    #[test]
    fn window_partly_off_screen_with_grabbable_title_is_reachable() {
        assert!(is_reachable(&ws(1800.0, 10.0), &[FULL_HD]));
        assert!(!is_reachable(&ws(1850.0, 10.0), &[FULL_HD]));
    }

    #[test]
    fn second_monitor_left_of_primary_counts() {
        let left = LogicalRect {
            x: -1440.0,
            y: 0.0,
            width: 1440.0,
            height: 900.0,
        };
        assert!(is_reachable(&ws(-1300.0, 50.0), &[FULL_HD, left]));
    }

    #[test]
    fn no_monitors_means_not_reachable() {
        assert!(!is_reachable(&ws(0.0, 0.0), &[]));
    }
}
