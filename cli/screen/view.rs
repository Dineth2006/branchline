use super::model::short;
use super::*;
use ratatui::{
    Frame,
    layout::{Constraint::*, Layout, Rect},
    style::{Color, Style, Stylize},
    text::{Line, Span},
    widgets::{Block, BorderType, Clear, Paragraph, Wrap},
};
use unicode_width::UnicodeWidthStr;
const ACCENT: Color = Color::Rgb(255, 139, 85);
const BG: Color = Color::Rgb(16, 22, 32);
const PANEL: Color = Color::Rgb(25, 34, 48);
const MUTED: Color = Color::Rgb(155, 174, 197);
const EDGE: Color = Color::Rgb(55, 72, 94);
fn lane(i: usize) -> Color {
    let (r, g, b) = [
        (255, 139, 85),
        (90, 220, 181),
        (152, 166, 255),
        (255, 202, 98),
        (218, 143, 255),
        (94, 208, 255),
        (255, 123, 153),
    ][i % 7];
    Color::Rgb(r, g, b)
}
fn panel(title: &str, focused: bool) -> Block<'_> {
    let color = if focused { ACCENT } else { MUTED };
    Block::bordered()
        .border_type(BorderType::Rounded)
        .border_style(if focused { ACCENT } else { EDGE })
        .title(format!(" {title} ").fg(color).bold())
        .bg(PANEL)
}
fn point(f: &mut Frame, a: Rect, x: i32, y: i32, s: &str, color: Color) {
    if x >= 0 && y >= 0 && x < i32::from(a.width) && y < i32::from(a.height) {
        f.buffer_mut()[(a.x + x as u16, a.y + y as u16)]
            .set_symbol(s)
            .set_fg(color);
    }
}
fn graph(f: &mut Frame, a: Rect, app: &mut App) {
    let g = app.graph();
    let Some(selected) = g.nodes.get(app.pos) else {
        f.render_widget(
            Paragraph::new(" No commits yet. Press p to start planning.").fg(MUTED),
            a,
        );
        return;
    };
    let w = i32::from(a.width);
    let h = i32::from(a.height);
    let dx = if app.drag.is_some() {
        app.offset
    } else if app.planning {
        (w / 2 - selected.x).min(3)
    } else {
        (w / 2 - selected.x).max(w - 13)
    };
    let dy = if app.drag.is_some() {
        app.vertical
    } else {
        (h / 2 - selected.lane as i32 * 3).min((h - 1).min(3))
    };
    let xy = |n: &Node| (n.x + dx, n.lane as i32 * 3 + dy);
    let mut hits = vec![];
    let mut paths = vec![];
    if app.planning && dy >= 0 {
        for x in dx.max(0)..w {
            paths.push((a.x + x as u16, a.y + dy.max(0) as u16, 0));
            point(f, a, x, dy, "─", lane(0))
        }
    }
    for n in &g.nodes {
        let (x, y) = xy(n);
        for &idx in &n.parents {
            let p = &g.nodes[idx];
            let (px, py) = xy(p);
            if x < 0 || px >= w {
                continue;
            }
            let bend = if n.merge || n.parents.len() > 1 {
                x - 3
            } else {
                px + 3
            };
            let color = lane(if n.merge || n.parents.len() > 1 {
                p.lane
            } else {
                n.lane
            });
            for col in (px + 1).max(0)..x.min(w) {
                let row = if col < bend { py } else { y };
                if app.planning && (0..h).contains(&row) {
                    paths.push((
                        a.x + col as u16,
                        a.y + row as u16,
                        if col < bend { p.lane } else { n.lane },
                    ));
                }
                point(f, a, col, row, "─", color);
            }
            if y != py {
                point(f, a, bend, py, if y > py { "╮" } else { "╯" }, color);
                point(f, a, bend, y, if y > py { "╰" } else { "╭" }, color);
                for row in (y.min(py) + 1).max(0)..y.max(py).min(h) {
                    point(f, a, bend, row, "│", color)
                }
            }
        }
    }
    for (i, n) in g.nodes.iter().enumerate() {
        let (x, y) = xy(n);
        if !(0..w).contains(&x) || !(0..h).contains(&y) {
            continue;
        }
        let active = i == app.pos;
        let color = lane(n.lane);
        let mark = if active {
            "◉"
        } else if n.merge || n.parents.len() > 1 {
            "◆"
        } else if n.done {
            "✓"
        } else if app.planning && n.number > 0 {
            "○"
        } else {
            "●"
        };
        point(f, a, x, y, mark, if active { Color::White } else { color });
        let (cx, cy) = (a.x + x as u16, a.y + y as u16);
        hits.push((cx, cy, i));
        let label = if app.planning && n.number == 0 && !n.merge {
            Some(n.title.as_str())
        } else {
            g.branches
                .iter()
                .find(|(_, tip)| *tip == i)
                .map(|(name, _)| short(name))
        };
        if let Some(name) = label.filter(|_| y > 0) {
            f.buffer_mut().set_stringn(
                cx,
                cy - 1,
                clean(name),
                (a.right() - cx) as usize,
                Style::default().fg(color).bold(),
            );
        }
        if active && y + 1 < h {
            let tag = if app.planning {
                n.title.clone()
            } else {
                n.id[..8].into()
            };
            f.buffer_mut().set_stringn(
                cx,
                cy + 1,
                clean(&tag),
                (a.right() - cx) as usize,
                Style::default().fg(BG).bg(ACCENT),
            );
        }
    }
    app.hits = hits;
    app.paths = paths;
    app.offset = dx;
    app.vertical = dy;
    if let Some((x, y)) = app.ghost
        && a.contains((x, y).into())
    {
        f.buffer_mut()[(x, y)].set_symbol("◎").set_fg(ACCENT);
    }
}
pub fn draw(f: &mut Frame, app: &mut App) {
    let area = f.area();
    f.render_widget(Block::new().bg(BG).fg(Color::White), area);
    if area.width < 36 || area.height < 12 {
        f.render_widget(
            Paragraph::new("Resize to 36 × 12 or larger").fg(ACCENT),
            area,
        );
        return;
    }
    let [top, summary, middle, bottom, footer] = Layout::vertical([
        Length(1),
        Length(1),
        Min(4),
        Length(if area.height >= 20 { 6 } else { 4 }),
        Length(1),
    ])
    .areas(area);
    let narrow = area.width < 72;
    let tabs = if narrow {
        [" Repo ", " Plan ", " PRs ", " Setup "]
    } else {
        [
            " Repository ",
            " Planning ",
            " Pull requests ",
            " Settings ",
        ]
    };
    let mut header = vec![Span::styled(
        if narrow { " BL " } else { "  BRANCHLINE  " },
        Style::default().fg(ACCENT).bold(),
    )];
    let mut x = header[0].width() as u16;
    for (i, t) in tabs.iter().enumerate() {
        app.tabs[i] = Rect::new(x, 0, t.len() as u16, 1);
        x += t.len() as u16;
        header.push(if usize::from(app.planning) == i {
            t.bg(ACCENT).fg(BG).bold()
        } else {
            t.fg(MUTED)
        });
    }
    header.push(format!("   {}", app.repo).fg(Color::White));
    f.render_widget(Line::from(header), top);
    f.render_widget(
        Line::from(format!("  {}", clean(&app.graph().summary))).fg(MUTED),
        summary,
    );
    let sidebar = if narrow {
        if app.side { area.width } else { 0 }
    } else {
        (area.width / 4).clamp(19, 32)
    };
    let [left, right] = Layout::horizontal([Length(sidebar), Min(0)]).areas(middle);
    let block = panel("Branches", app.side);
    app.list = block.inner(left);
    app.start = app.branch.saturating_sub(app.list.height as usize / 2).min(
        app.graph()
            .branches
            .len()
            .saturating_sub(app.list.height as usize),
    );
    let lines = app
        .graph()
        .branches
        .iter()
        .enumerate()
        .skip(app.start)
        .take(app.list.height as usize)
        .map(|(i, (name, tip))| {
            let l = app.graph().nodes.get(*tip).map_or(i, |n| n.lane);
            let line = Line::from(vec![
                " ● ".fg(if *tip == usize::MAX { EDGE } else { lane(l) }),
                clean(short(name)).into(),
            ]);
            if i == app.branch {
                line.bg(EDGE).bold()
            } else {
                line
            }
        })
        .collect::<Vec<_>>();
    f.render_widget(Paragraph::new(lines).block(block), left);
    let block = panel(
        if app.planning {
            "Plan  /  draft only"
        } else {
            "History  /  older → newer"
        },
        !app.side,
    );
    let canvas = block.inner(right);
    f.render_widget(block, right);
    app.hits.clear();
    app.paths.clear();
    if canvas.width > 0 {
        graph(f, canvas, app)
    }
    if let Some(n) = app.graph().nodes.get(app.pos) {
        let mut info = vec![
            Line::from(clean(&n.title)).bold(),
            Line::from(clean(&n.note)).fg(MUTED),
        ];
        if !n.id.is_empty() {
            info.push(Line::from("Enter  details     d  compare with parent").fg(ACCENT))
        }
        f.render_widget(
            Paragraph::new(info)
                .block(panel(
                    if app.planning {
                        "Selected node"
                    } else {
                        "Selected commit"
                    },
                    false,
                ))
                .wrap(Wrap { trim: false }),
            bottom,
        );
    }
    let keys = if narrow {
        " Tab focus  p mode  ? help  q quit"
    } else if app.planning {
        " b branch   c commit   m merge   Space done   p history   ? help   q quit"
    } else {
        " Tab branches   ← → select   Enter inspect   p plan   ? help   q quit"
    };
    f.render_widget(Line::from(keys).fg(ACCENT), footer);
    if let Some(popup) = &app.popup {
        let mut win = area.inner(ratatui::layout::Margin::new(2, 2));
        if popup.action.is_some() {
            let h = win.height.min(if popup.text.len() > 150 { 20 } else { 11 });
            let w = win.width.min(74);
            win = Rect::new((area.width - w) / 2, (area.height - h) / 2, w, h);
        }
        let block = panel(&popup.title, true);
        let inner = block.inner(win);
        f.render_widget(Clear, win);
        f.render_widget(block, win);
        if let Some(diff) = &popup.diff {
            app.scroll = app.scroll.min(
                diff.len()
                    .saturating_sub(inner.height as usize)
                    .min(u16::MAX as usize) as u16,
            );
            let [left, right] = Layout::horizontal([Percentage(50), Percentage(50)]).areas(inner);
            let max = diff
                .iter()
                .skip(app.scroll as usize)
                .take(inner.height as usize)
                .flatten()
                .map(|s| s.width() + 3)
                .max()
                .unwrap_or_default();
            app.horizontal = app.horizontal.min(
                max.saturating_sub(right.width as usize)
                    .min(u16::MAX as usize) as u16,
            );
            for (side, rect) in [left, right].into_iter().enumerate() {
                let rows = diff
                    .iter()
                    .skip(app.scroll as usize)
                    .take(inner.height as usize)
                    .map(|pair| patch(&pair[side]))
                    .collect::<Vec<_>>();
                f.render_widget(Paragraph::new(rows).scroll((0, app.horizontal)), rect);
            }
        } else {
            let text = if popup.action.is_some() {
                format!(
                    "{}\n\n› {}▏\n\nEnter  accept     Esc  cancel",
                    popup.text, app.input
                )
            } else {
                popup.text.clone()
            };
            f.render_widget(
                Paragraph::new(clean(&text))
                    .wrap(Wrap { trim: false })
                    .scroll((app.scroll, 0)),
                inner,
            );
        }
    }
}
fn patch(s: &str) -> Line<'_> {
    let fg = match s.chars().next() {
        Some('+') => Color::LightGreen,
        Some('-') => Color::LightRed,
        Some('@') => ACCENT,
        _ => MUTED,
    };
    let mut words = s
        .split_inclusive(' ')
        .map(|w| {
            if matches!(
                w.trim(),
                "fn" | "let"
                    | "const"
                    | "return"
                    | "pub"
                    | "class"
                    | "def"
                    | "function"
                    | "if"
                    | "else"
                    | "import"
                    | "use"
            ) {
                w.fg(Color::LightMagenta)
            } else {
                w.fg(fg)
            }
        })
        .collect::<Vec<_>>();
    words.insert(0, " │ ".fg(EDGE));
    Line::from(words)
}
