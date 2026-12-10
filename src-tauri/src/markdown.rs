//! Markdown → sanitised HTML rendering used by the preview pane and PDF export.

use comrak::Options;

fn options() -> Options<'static> {
    let mut options = Options::default();
    options.extension.strikethrough = true;
    options.extension.table = true;
    options.extension.tasklist = true;
    options.extension.autolink = true;
    options.extension.footnotes = true;
    // Raw HTML is passed through by comrak and then cleaned by ammonia.
    options.render.r#unsafe = true;
    // `data-sourcepos` lets the frontend map preview elements to source lines.
    options.render.sourcepos = true;
    options
}

/// Renders GitHub-flavoured markdown to HTML that is safe to inject into the webview.
pub fn render(markdown: &str) -> String {
    let html = comrak::markdown_to_html(markdown, &options());
    let mut cleaner = ammonia::Builder::default();
    cleaner
        .add_generic_attributes(["data-sourcepos", "class", "id", "align"])
        .add_tags(["input", "section"])
        .add_tag_attributes("input", ["type", "checked", "disabled"])
        .add_tag_attributes("img", ["width", "height"])
        .add_url_schemes(["file"]);
    cleaner.clean(&html).to_string()
}

#[cfg(test)]
mod tests {
    use super::render;

    #[test]
    fn renders_basic_formatting() {
        let html = render("# Title\n\nSome **bold** and *italic* and ~~gone~~ text.");
        assert!(html.contains("<h1") && html.contains("Title</h1>"));
        assert!(html.contains(">bold</strong>"));
        assert!(html.contains(">italic</em>"));
        assert!(html.contains(">gone</del>"));
    }

    #[test]
    fn renders_tables_and_task_lists() {
        let html = render("| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n");
        assert!(html.contains("<table"));
        assert!(html.contains("<td>1</td>") || html.contains(">1</td>"));
        assert!(html.contains("type=\"checkbox\""));
        assert!(html.contains("checked"));
    }

    #[test]
    fn includes_source_positions() {
        let html = render("first\n\nsecond\n");
        assert!(html.contains("data-sourcepos=\"1:1-1:5\""));
        assert!(html.contains("data-sourcepos=\"3:1-3:6\""));
    }

    #[test]
    fn strips_scripts_and_event_handlers() {
        let html = render("<script>alert(1)</script>\n\n<img src=\"x.png\" onerror=\"alert(1)\">\n\n[x](javascript:alert(1))");
        assert!(!html.contains("<script"));
        assert!(!html.contains("onerror"));
        assert!(!html.contains("javascript:"));
    }

    #[test]
    fn keeps_relative_and_file_image_urls() {
        let html = render("![a](images/pic.png)\n\n![b](file:///C:/pics/pic%20two.png)");
        assert!(html.contains("src=\"images/pic.png\""));
        assert!(html.contains("src=\"file:///C:/pics/pic%20two.png\""));
    }
}
