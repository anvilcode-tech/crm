//! The PDF of a summary: A4, the built-in Helvetica (no font files to ship), a table of counters, the activity per kind and a bar per day.
//! The built-in fonts only cover Latin-1: other characters are printed as `?` (embed a TTF font for Cyrillic names).
use printpdf::{BuiltinFont, Color, IndirectFontRef, Mm, PdfDocument, PdfDocumentReference, PdfLayerReference, Rect, Rgb};

use crate::Summary;

const W: f32 = 210.0;
const H: f32 = 297.0;
const LEFT: f32 = 20.0;
const RIGHT: f32 = W - 20.0;
const TOP: f32 = H - 20.0;
const BOTTOM: f32 = 20.0;
const ORANGE: (f32, f32, f32) = (0.93, 0.42, 0.13);
const GREY: (f32, f32, f32) = (0.45, 0.45, 0.45);
const INK: (f32, f32, f32) = (0.1, 0.1, 0.1);

struct Writer {
    doc: PdfDocumentReference,
    layer: PdfLayerReference,
    regular: IndirectFontRef,
    bold: IndirectFontRef,
    y: f32,
}

impl Writer {
    fn color(&self, (r, g, b): (f32, f32, f32)) {
        self.layer.set_fill_color(Color::Rgb(Rgb::new(r, g, b, None)));
    }

    /// Room for `height` mm, or a new page.
    fn need(&mut self, height: f32) {
        if self.y - height < BOTTOM {
            let (page, layer) = self.doc.add_page(Mm(W), Mm(H), "Layer 1");
            self.layer = self.doc.get_page(page).get_layer(layer);
            self.y = TOP;
        }
    }

    fn text(&self, s: &str, size: f32, x: f32, bold: bool) {
        self.layer.use_text(latin1(s), size, Mm(x), Mm(self.y), if bold { &self.bold } else { &self.regular });
    }

    fn heading(&mut self, s: &str) {
        self.need(16.0);
        self.y -= 10.0;
        self.color(INK);
        self.text(s, 13.0, LEFT, true);
        self.y -= 2.5;
        self.color(ORANGE);
        self.layer.add_rect(Rect::new(Mm(LEFT), Mm(self.y), Mm(RIGHT), Mm(self.y + 0.6)));
        self.y -= 4.0;
    }

    /// A row of two columns: the label on the left, the value on the right edge (approximate width of Helvetica digits).
    fn row(&mut self, label: &str, value: &str) {
        self.need(7.0);
        self.y -= 6.5;
        self.color(INK);
        self.text(label, 10.5, LEFT, false);
        #[allow(clippy::cast_precision_loss)]
        let width = value.chars().count() as f32 * 1.95;
        self.text(value, 10.5, RIGHT - width, true);
    }

    fn note(&mut self, s: &str) {
        self.need(7.0);
        self.y -= 6.5;
        self.color(GREY);
        self.text(s, 9.5, LEFT, false);
    }
}

/// Replaces what the built-in fonts cannot print.
fn latin1(s: &str) -> String {
    s.chars().map(|c| if (c as u32) < 0x100 { c } else { '?' }).collect()
}

pub fn render(s: &Summary) -> Result<Vec<u8>, printpdf::Error> {
    let (doc, page, layer) = PdfDocument::new(format!("AnvilCRM report: {}", latin1(&s.workspace)), Mm(W), Mm(H), "Layer 1");
    let regular = doc.add_builtin_font(BuiltinFont::Helvetica)?;
    let bold = doc.add_builtin_font(BuiltinFont::HelveticaBold)?;
    let layer = doc.get_page(page).get_layer(layer);
    let mut w = Writer { doc, layer, regular, bold, y: TOP };

    w.color(ORANGE);
    w.text("ANVILCRM", 9.0, LEFT, true);
    w.y -= 10.0;
    w.color(INK);
    w.text(&s.workspace, 22.0, LEFT, true);
    w.y -= 7.0;
    w.color(GREY);
    w.text(&format!("Report of {} UTC, activity of the last {} days", s.generated_at.format("%Y-%m-%d %H:%M"), s.days), 10.0, LEFT, false);

    w.heading("Records");
    if s.counts.is_empty() {
        w.note("No module of this build offers counters.");
    }
    for c in &s.counts {
        w.row(&c.label, &c.count.to_string());
    }

    w.heading("Activity by kind");
    if s.activity.is_empty() {
        w.note("Nothing happened in this period.");
    }
    for a in &s.activity {
        w.row(&a.kind, &a.count.to_string());
    }

    if !s.per_day.is_empty() {
        w.heading("Activity by day");
        let max = s.per_day.iter().map(|d| d.count).max().unwrap_or(1).max(1);
        for d in &s.per_day {
            w.need(6.0);
            w.y -= 5.5;
            w.color(GREY);
            w.text(&d.day.format("%Y-%m-%d").to_string(), 9.0, LEFT, false);
            #[allow(clippy::cast_precision_loss)]
            let len = (RIGHT - LEFT - 45.0) * d.count as f32 / max as f32;
            w.color(ORANGE);
            w.layer.add_rect(Rect::new(Mm(LEFT + 30.0), Mm(w.y - 0.3), Mm(LEFT + 30.0 + len.max(0.8)), Mm(w.y + 3.0)));
            w.color(INK);
            w.text(&d.count.to_string(), 9.0, LEFT + 32.0 + len.max(0.8), false);
        }
    }

    w.heading("Modules of this build");
    for m in &s.modules {
        w.row(&format!("{} ({})", m.label, m.id), m.version);
    }

    w.doc.save_to_bytes()
}
