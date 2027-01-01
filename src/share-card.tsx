import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { Dialog } from './components';
import { goalTitleLength } from './goal-title.mjs';
import { cardPages, type CardRow, type CardSection } from './recap-data.mjs';

const themes = {
  sunset: { name: 'Sunset Paper', page: '#ffd077', paper: '#fff5df', ink: '#48251f', accent: '#9f2e37', tape: '#ff775f', secondary: '#fed9cc' },
  mint: { name: 'Mint Notebook', page: '#83d9bb', paper: '#f1fff5', ink: '#183d34', accent: '#105f52', tape: '#63d5b1', secondary: '#cdf1d9' },
  berry: { name: 'Berry Pop', page: '#dea4f7', paper: '#fff2fa', ink: '#48244c', accent: '#872b78', tape: '#ed81bf', secondary: '#fadbfa' },
};
type Theme = keyof typeof themes;

function wrapped(ctx: CanvasRenderingContext2D, text: string, width: number, count: number) {
  const units = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text.replace(/\s+/g, ' ').trim());
  const lines: string[] = [];
  let line = '';
  for (const { segment } of units) {
    if (ctx.measureText(line + segment).width <= width) { line += segment; continue; }
    if (lines.length === count - 1) {
      const end = Array.from(line);
      while (end.length && ctx.measureText(end.join('') + '…').width > width) end.pop();
      return [...lines, end.join('').trimEnd() + '…'];
    }
    const space = line.lastIndexOf(' ');
    if (segment !== ' ' && space > 0) {
      lines.push(line.slice(0, space));
      line = line.slice(space + 1) + segment;
    } else {
      lines.push(line);
      line = segment.trimStart();
    }
  }
  return [...lines, line];
}

function draw(canvas: HTMLCanvasElement, title: string, period: string, theme: Theme, section: CardSection, rows: CardRow[], position: string, mascot?: HTMLImageElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const { width, height } = canvas;
  const { page, paper, ink, accent, tape, secondary } = themes[theme];
  const story = height > width;
  const label = (value: string, x: number, y: number, font: string, color = ink, max = 884) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, max);
  };
  const box = (x: number, y: number, w: number, h: number, radius: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  };
  ctx.fillStyle = page;
  ctx.fillRect(0, 0, width, height);
  box(57, 74, 978, height - 126, 29, accent);
  box(44, 57, 978, height - 126, 29, paper);
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 2;
  for (let y = 131; y < height - 81; y += 38) {
    ctx.beginPath(); ctx.moveTo(56, y); ctx.lineTo(1009, y); ctx.stroke();
  }
  for (let x = 96; x < 1000; x += 39) box(x, 83, 10, 10, 5, page);
  ctx.save();
  ctx.translate(845, 69);
  ctx.rotate(0.13);
  box(-100, -28, 200, 56, 3, tape);
  for (let x = -83; x < 100; x += 20) box(x, -26, 4, 52, 1, secondary);
  ctx.restore();
  label(period, 100, 155, 'bold 27px system-ui', accent);
  ctx.font = 'bold 67px Georgia';
  const heading = wrapped(ctx, section.title, 875, 2);
  heading.forEach((line, i) => label(line, 96, 230 + i * 70, 'bold 67px Georgia'));
  const subY = 286 + (heading.length - 1) * 70;
  ctx.font = 'bold 32px system-ui';
  label(wrapped(ctx, title, 880, 1)[0], 99, subY, 'bold 32px system-ui', accent);
  let y = subY + 37;
  if (section.metrics) {
    const stats = section.metrics.length === 4;
    const tileHeight = stats ? (story ? 225 : 165) : 112;
    section.metrics.forEach(({ label: name, value }, i) => {
      const x = 96 + (i % 2) * 450;
      const top = y + Math.floor(i / 2) * (tileHeight + 17);
      box(x, top, 423, tileHeight, 15, secondary);
      const offset = stats ? (story ? 35 : 19) : 0;
      label(value, x + 23, top + 59 + offset, stats ? 'bold 56px Georgia' : 'bold 43px Georgia', ink, 369);
      label(name, x + 23, top + 90 + offset, 'bold 25px system-ui', accent, 369);
    });
    y += Math.ceil(section.metrics.length / 2) * (tileHeight + 17) + 14;
  }
  const rowHeight = story ? 172 : 123;
  const marks = { check: '✓', dot: '○', arrow: '↪', star: '✦' };
  rows.forEach(({ text, detail, mark }, i) => {
    const top = y + i * rowHeight;
    box(96, top + 4, 876, rowHeight - 11, 13, i % 2 ? paper : secondary);
    label(marks[mark], 117, top + 45, 'bold 36px system-ui', accent);
    const font = text.length > 75 ? '600 28px system-ui' : '600 33px system-ui';
    ctx.font = font;
    const lines = wrapped(ctx, text, 784, story ? 4 : 3);
    lines.forEach((line, index) => label(line, 172, top + 36 + index * 30, font));
    if (detail) {
      ctx.font = 'bold 23px system-ui';
      label(wrapped(ctx, detail, 784, 1)[0], 172, top + 32 + lines.length * 28, 'bold 23px system-ui', accent);
    }
  });
  if (!rows.length && section.empty) label(section.empty, 100, y + 53, '600 33px system-ui', ink, 865);
  if (section.id === 'stats') {
    if (mascot) {
      const size = story ? 374 : 157;
      ctx.save();
      ctx.translate(story ? 533 : 272, story ? 1260 : 810);
      ctx.rotate(-0.12);
      box(-size / 2 + 9, -size / 2 + 12, size, size, 28, accent);
      box(-size / 2, -size / 2, size, size, 28, '#fff5df');
      ctx.beginPath();
      ctx.roundRect(-size / 2, -size / 2, size, size, 28);
      ctx.clip();
      ctx.drawImage(mascot, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(mascot && !story ? 635 : 535, story ? (mascot ? 1564 : 1240) : 817);
    ctx.rotate(-0.09);
    box(-218, -52, 436, 104, 9, tape);
    const stars = ['✦', '✧', '✦'];
    stars.forEach((star, i) => label(star, -134 + i * 108, 29, 'bold 79px Georgia', accent));
    ctx.restore();
  }
  ctx.save();
  ctx.translate(102, height - 118);
  ctx.rotate(-0.038);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(-8, -38, 154, 50);
  label('GoalRats', 0, 0, 'bold 34px Georgia', accent);
  ctx.restore();
  ctx.textAlign = 'right';
  label(position, 963, height - 118, 'bold 23px system-ui', accent);
  ctx.textAlign = 'start';
  return true;
}

export function ShareCard({ name, period, sections, onClose, unexpectedEditor, onEvent }: {
  name: string; period: string; sections: CardSection[]; onClose: () => void; unexpectedEditor?: ReactNode;
  onEvent: (event: 'storyDownloads' | 'postDownloads' | 'canvaClicks') => void;
}) {
  const [theme, setTheme] = useState<Theme>('sunset');
  const [story, setStory] = useState(true);
  const [index, setIndex] = useState(0);
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [mascot, setMascot] = useState<HTMLImageElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  const annual = sections.length > 1;
  const section = sections[index];
  const pages = useMemo(() => cardPages(section, story), [section, story]);
  const rows = pages[page];
  const position = [annual && `${index + 1} / ${sections.length}`, pages.length > 1 && `Page ${page + 1} / ${pages.length}`].filter(Boolean).join(' · ');
  useEffect(() => {
    if (!annual) return;
    const sticker = new Image();
    sticker.onload = () => setMascot(sticker);
    sticker.src = '/canva/mascot.webp';
    return () => { sticker.onload = null; };
  }, [annual]);
  useEffect(() => {
    setError('');
    try {
      const drawn = Boolean(canvas.current && draw(canvas.current, name, period, theme, section, rows, position, mascot));
      setReady(drawn);
      if (!drawn) setError('PNG preview is unavailable in this browser.');
    } catch {
      setReady(false);
      setError('Could not render the PNG preview.');
    }
  }, [name, period, theme, section, rows, position, mascot]);
  const go = (next: number) => { setIndex(next); setPage(0); };
  const move = (direction: -1 | 1) => {
    const next = page + direction;
    if (next >= 0 && next < pages.length) setPage(next);
    else if (direction === 1 && index < sections.length - 1) go(index + 1);
    else if (direction === -1 && index > 0) {
      setIndex(index - 1);
      setPage(cardPages(sections[index - 1], story).length - 1);
    }
  };
  function download() {
    setError('');
    try {
      canvas.current?.toBlob((blob) => {
        if (!blob) { setError('Could not download the PNG. Try again.'); return; }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `goalrats-${period.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${section.id}-${page + 1}-${story ? 'story' : 'post'}.png`;
        link.click();
        onEvent(story ? 'storyDownloads' : 'postDownloads');
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    } catch { setError('Could not download the PNG. Try again.'); }
  }
  const description = [section.title, name, period, ...(section.metrics ?? []).map(({ label, value }) => `${label}: ${value}`), ...rows.map(({ text, detail }) => [text, detail].filter(Boolean).join(' — ')), !rows.length && section.empty].filter(Boolean).join('. ');
  return <Dialog title={annual ? 'Annual Recap' : 'Canva Share Card'} onClose={onClose}>
    <div className="share-controls">
      <label>Instagram format<select value={story ? 'story' : 'post'} onChange={(event) => { setStory(event.target.value === 'story'); setPage(0); }}>
        <option value="story">Story · 9:16</option><option value="post">Post · 1:1</option>
      </select></label>
      <label>Theme<select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
        {Object.entries(themes).map(([id, option]) => <option key={id} value={id}>{option.name}</option>)}
      </select></label>
    </div>
    {annual && <div className="share-indicators" aria-label="Recap sections">{sections.map((slide, i) => <button key={slide.id} type="button"
      title={slide.title} aria-label={slide.title} aria-current={i === index ? 'step' : undefined} onClick={() => go(i)}>{i + 1}</button>)}</div>}
    <canvas ref={canvas} className={`share-preview ${story ? 'story' : 'post'}`} width={1080} height={story ? 1920 : 1080} role="img" aria-label={description}
      onPointerDown={(event) => { start.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerCancel={() => { start.current = undefined; }}
      onPointerUp={(event) => {
        if (!start.current) return;
        const dx = event.clientX - start.current.x, dy = event.clientY - start.current.y;
        start.current = undefined;
        if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
      }} />
    {(annual || pages.length > 1) && <div className="share-navigation" aria-label="Card navigation">
      <button type="button" className="button outline small" onClick={() => move(-1)} disabled={!index && !page}><ChevronLeft size={15} /> Back</button>
      <span aria-live="polite">{section.title} · {position}</span>
      <button type="button" className="button outline small" onClick={() => move(1)} disabled={index === sections.length - 1 && page === pages.length - 1}>Next <ChevronRight size={15} /></button>
    </div>}
    {section.id === 'unexpected' && unexpectedEditor}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="dialog-actions share-actions">
      <button type="button" className="button primary" disabled={!ready} onClick={download}><Download size={16} /> Download PNG</button>
      <a className="button outline" href={story ? 'https://www.canva.com/create/instagram-stories/' : 'https://www.canva.com/create/instagram-posts/'} target="_blank" rel="noopener noreferrer" onClick={() => onEvent('canvaClicks')}><ArrowUpRight size={16} /> Open in Canva</a>
    </div>
  </Dialog>;
}

export function UnexpectedMomentEditor({ save }: { save: (text: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const over = goalTitleLength(text) > 240;
  return <details className="unexpected-editor">
    <summary>Add unexpected moment</summary>
    <form onSubmit={async (event) => {
      event.preventDefault();
      if (!text.trim() || over || busy) return;
      setBusy(true);
      setError('');
      try { await save(text.trim()); setText(''); }
      catch (problem) { setError((problem as Error).message); }
      finally { setBusy(false); }
    }}>
      <label>Unexpected moment<textarea rows={2} value={text} disabled={busy} onChange={(event) => setText(event.target.value)} required /></label>
      {over && <p className="error" role="alert">Use up to 240 characters.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button outline small" disabled={!text.trim() || over || busy}>{busy ? 'Saving…' : 'Save moment'}</button>
    </form>
  </details>;
}
