const path = require('path');
const PDFDocument = require('pdfkit');

const amount = (value) => Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateLabel = (value) => `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;

async function renderAccountBook(book) {
  const annual = book.period === 'annual';
  const doc = new PDFDocument({ size: 'A4', margin: 40, autoFirstPage: false, bufferPages: true,
    info: { Title: `Nagarani Temple - Account Book - ${book.label}`, Author: 'Nagarani Temple Management' } });
  const buffers = [];
  const result = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => buffers.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);
  });
  try {
    doc.registerFont('Book', path.join(__dirname, '../../assets/fonts/NotoSansTamil.ttf'));
    doc.font('Book');
    const left = 40;
    const right = 555.28;
    const columns = [left, 110, 365.28, 460.28, right];
    const bottom = 774;
    const bodyTop = annual ? 160 : 144;
    const lineHeight = Math.max(14, Math.ceil(doc.fontSize(9.5).currentLineHeight(true)) + 1);
    let y;
    const text = (value, x, top, width, size = 9.5, align = 'left') => {
      const content = String(value);
      doc.fontSize(size);
      while (doc.widthOfString(content) > width && size > 6) doc.fontSize(size -= 0.5);
      const measured = doc.widthOfString(content);
      const offset = align === 'right' ? width - measured : align === 'center' ? (width - measured) / 2 : 0;
      doc.fillColor('#20282b').text(content, x + Math.max(0, offset), top, { lineBreak: false });
    };
    const grid = (top, height, fill, mergeLabel = false) => {
      if (fill) doc.rect(left, top, right - left, height).fill(fill);
      doc.lineWidth(0.5).strokeColor('#9baeb8');
      for (const x of columns) if (!mergeLabel || x !== columns[1]) doc.moveTo(x, top).lineTo(x, top + height).stroke();
      doc.moveTo(left, top).lineTo(right, top).stroke();
      doc.moveTo(left, top + height).lineTo(right, top + height).stroke();
    };
    const newPage = () => {
      doc.addPage();
      text('Nagarani Temple Management', left, 36, right - left, 17, 'center');
      text(annual ? 'Annual Account Book' : 'Monthly Account Book', left, 64, right - left, 12, 'center');
      text(book.label, left, 87, right - left, 11, 'center');
      if (annual) text(`${dateLabel(book.from)} - ${dateLabel(book.to)}`, left, 107, right - left, 9, 'center');
      y = bodyTop - 28;
      grid(y, 28, '#edf3f5');
      ['Date', 'Particulars', 'Credit (INR)', 'Debit (INR)'].forEach((label, index) => text(label, columns[index] + 6, y + 7, columns[index + 1] - columns[index] - 12, 9.5, index > 1 ? 'right' : 'left'));
      y += 28;
    };
    // Wrap explicitly so long notes continue across pages without losing table headings.
    const wrap = (value, width) => {
      doc.fontSize(9.5);
      const lines = [];
      for (const paragraph of value.split(/\r?\n/)) {
        let line = '';
        for (const word of paragraph.split(/\s+/).filter(Boolean)) {
          const candidate = line ? `${line} ${word}` : word;
          if (doc.widthOfString(candidate) <= width) { line = candidate; continue; }
          if (line) lines.push(line);
          line = '';
          if (doc.widthOfString(word) <= width) { line = word; continue; }
          for (const { segment } of new Intl.Segmenter('ta', { granularity: 'grapheme' }).segment(word)) {
            if (line && doc.widthOfString(line + segment) > width) { lines.push(line); line = ''; }
            line += segment;
          }
        }
        lines.push(line);
      }
      return lines;
    };
    newPage();
    if (!book.entries.length) {
      grid(y, 38);
      text(`No transactions recorded for this ${annual ? 'financial year' : 'month'}.`, columns[1] + 6, y + 12, columns[2] - columns[1] - 12);
      y += 38;
    }
    for (const [entryIndex, entry] of book.entries.entries()) {
      const lines = wrap([entry.particulars, entry.details].filter(Boolean).join('\n'), columns[2] - columns[1] - 12);
      const rowHeight = Math.max(28, lines.length * lineHeight + 12);
      const reserve = entryIndex === book.entries.length - 1 ? 72 : 0;
      if (y > bodyTop && rowHeight + reserve <= bottom - bodyTop && y + rowHeight + reserve > bottom) newPage();
      else if (rowHeight <= bottom - bodyTop && y + rowHeight > bottom) newPage();
      let start = 0;
      while (start < lines.length) {
        if (y + 28 > bottom) newPage();
        const count = Math.min(lines.length - start, Math.floor((bottom - y - 12) / lineHeight));
        if (count < 1) { newPage(); continue; }
        const height = Math.max(28, count * lineHeight + 12);
        grid(y, height);
        if (start === 0) {
          text(dateLabel(entry.date), left + 6, y + 7, columns[1] - left - 12, 9);
          text(entry.credit ? amount(entry.credit) : '-', columns[2] + 6, y + 7, columns[3] - columns[2] - 12, 9, 'right');
          text(entry.debit ? amount(entry.debit) : '-', columns[3] + 6, y + 7, right - columns[3] - 12, 9, 'right');
        }
        for (let index = 0; index < count; index += 1) text(lines[start + index], columns[1] + 6, y + 6 + index * lineHeight, columns[2] - columns[1] - 12);
        start += count;
        y += height;
      }
    }
    if (y + 72 > bottom) newPage();
    grid(y, 30, '#edf3f5', true);
    text(annual ? 'Annual Totals' : 'Monthly Totals', left + 6, y + 8, columns[2] - left - 12, 10);
    text(amount(book.totals.credit), columns[2] + 6, y + 8, columns[3] - columns[2] - 12, 9, 'right');
    text(amount(book.totals.debit), columns[3] + 6, y + 8, right - columns[3] - 12, 9, 'right');
    text(`Net for ${annual ? 'Financial Year' : 'Month'} (Credit - Debit)`, left + 6, y + 45, 330, 10);
    text(`${amount(book.totals.net)} INR`, left + 330, y + 45, right - left - 336, 10, 'right');
    const pages = doc.bufferedPageRange();
    for (let index = pages.start; index < pages.start + pages.count; index += 1) {
      doc.switchToPage(index);
      text('Nagarani Temple Management', left, 794, 330, 8);
      text(`Page ${index + 1} of ${pages.count}`, right - 120, 794, 120, 8, 'right');
    }
    doc.end();
  } catch (err) { doc.destroy(err); }
  return result;
}

module.exports = { renderAccountBook };
