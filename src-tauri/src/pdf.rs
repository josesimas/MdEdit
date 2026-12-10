//! PDF export of the window's print layout.
//!
//! On Windows the WebView2 `PrintToPdf` API writes the file directly. Other
//! platforms open the system print dialog, which offers saving as PDF.

use std::path::Path;

use tauri::WebviewWindow;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Paper {
    A4,
    Letter,
}

impl Paper {
    pub fn parse(name: &str) -> Self {
        if name.eq_ignore_ascii_case("letter") {
            Paper::Letter
        } else {
            Paper::A4
        }
    }

    /// Page size in inches (width, height).
    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn size_inches(self) -> (f64, f64) {
        match self {
            Paper::A4 => (8.27, 11.69),
            Paper::Letter => (8.5, 11.0),
        }
    }
}

#[cfg(windows)]
pub async fn export(window: &WebviewWindow, path: &Path, paper: Paper) -> Result<bool, String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    const MARGIN_INCHES: f64 = 0.75;

    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let target = HSTRING::from(path.as_os_str());
    let (width, height) = paper.size_inches();

    window
        .with_webview(move |webview| {
            let tx = std::sync::Arc::new(std::sync::Mutex::new(Some(tx)));
            let send = {
                let tx = tx.clone();
                move |result: Result<(), String>| {
                    if let Some(tx) = tx.lock().unwrap().take() {
                        let _ = tx.send(result);
                    }
                }
            };
            let on_done = send.clone();
            let started = (|| -> windows::core::Result<()> {
                unsafe {
                    let core: ICoreWebView2_7 = webview.controller().CoreWebView2()?.cast()?;
                    let environment: ICoreWebView2Environment6 = webview.environment().cast()?;
                    let settings = environment.CreatePrintSettings()?;
                    settings.SetPageWidth(width)?;
                    settings.SetPageHeight(height)?;
                    settings.SetMarginTop(MARGIN_INCHES)?;
                    settings.SetMarginBottom(MARGIN_INCHES)?;
                    settings.SetMarginLeft(MARGIN_INCHES)?;
                    settings.SetMarginRight(MARGIN_INCHES)?;
                    settings.SetShouldPrintBackgrounds(true)?;
                    settings.SetShouldPrintHeaderAndFooter(false)?;
                    let handler = PrintToPdfCompletedHandler::create(Box::new(
                        move |status, succeeded| {
                            on_done(match status {
                                Err(e) => Err(e.to_string()),
                                Ok(()) if !succeeded => {
                                    Err("The PDF could not be written".to_string())
                                }
                                Ok(()) => Ok(()),
                            });
                            Ok(())
                        },
                    ));
                    core.PrintToPdf(&target, &settings, &handler)
                }
            })();
            if let Err(e) = started {
                send(Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;

    rx.await
        .map_err(|_| "PDF export was interrupted".to_string())??;
    Ok(true)
}

#[cfg(not(windows))]
pub async fn export(window: &WebviewWindow, _path: &Path, _paper: Paper) -> Result<bool, String> {
    window.print().map_err(|e| e.to_string())?;
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::Paper;

    #[test]
    fn parses_paper_names() {
        assert_eq!(Paper::parse("letter"), Paper::Letter);
        assert_eq!(Paper::parse("Letter"), Paper::Letter);
        assert_eq!(Paper::parse("a4"), Paper::A4);
        assert_eq!(Paper::parse("anything"), Paper::A4);
    }
}
