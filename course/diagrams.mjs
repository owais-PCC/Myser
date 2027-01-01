// The drawings of the course. Each is 720 wide; text is never smaller than 14.
const INK = '#0f1f1a', GREEN = '#0b6649', SOFT = '#e3f5ec', LINE = '#9db3a9', WARM = '#d8502a', PAPER = '#ffffff', GREY = '#57665f';
const t = (x, y, text, { size = 15, weight = 500, fill = INK, anchor = 'middle' } = {}) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${text}</text>`;
/** A box with a title and, below it, smaller lines. */
const box = (x, y, w, h, title, lines = [], { fill = PAPER, stroke = LINE, ink = INK } = {}) => {
  const top = y + h / 2 - (lines.length * 19) / 2 + 5;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>${t(x + w / 2, top, title, { weight: 600, size: 16, fill: ink })}${lines.map((l, i) => t(x + w / 2, top + 20 + i * 19, l, { size: 14, fill: ink === INK ? GREY : ink })).join('')}`;
};
const DARK = { fill: GREEN, stroke: GREEN, ink: '#ffffff' }, MINT = { fill: SOFT, stroke: '#9fd6bd' };
const arrow = (x1, y1, x2, y2, label, { dy = -9, dx = 0, color = INK, anchor = 'middle' } = {}) => {
  const a = Math.atan2(y2 - y1, x2 - x1), p = (d, o) => `${(x2 - d * Math.cos(a) + o * Math.sin(a)).toFixed(1)},${(y2 - d * Math.sin(a) - o * Math.cos(a)).toFixed(1)}`;
  return `<line x1="${x1}" y1="${y1}" x2="${x2 - 8 * Math.cos(a)}" y2="${y2 - 8 * Math.sin(a)}" stroke="${color}" stroke-width="2"/><polygon points="${x2},${y2} ${p(11, 5.5)} ${p(11, -5.5)}" fill="${color}"/>${label ? t((x1 + x2) / 2 + dx, (y1 + y2) / 2 + dy, label, { size: 14, fill: GREY, anchor }) : ''}`;
};
const svg = (h, body) => (alt) => `<svg viewBox="0 0 720 ${h}" role="img" aria-label="${alt}" font-family="'Geist Variable',system-ui,sans-serif">${body}</svg>`;

export const DIAGRAMS = {
  books: svg(290, [
    box(260, 10, 200, 52, 'You', ['one login'], DARK), arrow(300, 62, 180, 104), arrow(420, 62, 540, 104),
    box(20, 106, 320, 174, '', [], MINT), t(180, 134, 'Books: Our home', { weight: 600, size: 16 }), box(36, 152, 138, 112, 'Accounts', ['Cash', 'Bank', 'Card']), box(186, 152, 138, 112, 'Categories', ['Groceries', 'Rent', 'Salary']),
    box(380, 106, 320, 174, '', [], MINT), t(540, 134, 'Books: My shop', { weight: 600, size: 16 }), box(396, 152, 138, 112, 'Accounts', ['Till', 'Business bank']), box(546, 152, 138, 112, 'Categories', ['Sales', 'Stock', 'Rent']),
  ].join('')),
  flow: svg(230, [
    box(20, 60, 150, 76, 'Income', ['salary, sales'], MINT), arrow(170, 98, 252, 98, 'comes in'),
    `<rect x="254" y="14" width="212" height="202" rx="18" fill="none" stroke="${GREEN}" stroke-width="2"/>`, t(360, 40, 'Your accounts', { weight: 600, size: 16 }), box(284, 56, 152, 50, 'Bank', [], DARK), box(284, 150, 152, 50, 'Cash', [], DARK), arrow(360, 106, 360, 149, 'transfer', { dx: 12, dy: 5, anchor: 'start' }),
    arrow(466, 98, 548, 98, 'goes out'), box(550, 60, 150, 76, 'Expense', ['food, rent'], { fill: '#fdeee8', stroke: '#f0b9a5' }),
  ].join('')),
  void: svg(210, [
    box(20, 20, 200, 78, 'Original entry', ['Groceries +2,350', 'Cash −2,350']), t(244, 64, '+', { size: 26 }), box(268, 20, 200, 78, 'Opposite entry', ['Groceries −2,350', 'Cash +2,350'], { fill: '#fdeee8', stroke: '#f0b9a5' }), t(492, 64, '=', { size: 26 }), box(516, 20, 184, 78, 'Effect: zero', ['as if it never was'], DARK),
    arrow(120, 98, 120, 142), arrow(368, 98, 368, 142), box(20, 144, 448, 50, 'The history keeps both', [], MINT),
  ].join('')),
  bank: svg(190, [
    box(10, 30, 140, 84, 'Your bank', ['website or app']), arrow(150, 72, 214, 72, 'file'), box(216, 30, 150, 84, 'To review', ['Myserly suggests'], MINT), arrow(366, 72, 458, 72, 'you confirm', { color: WARM }), box(460, 30, 120, 84, 'Your books', [], DARK), arrow(580, 72, 622, 72), box(624, 30, 86, 84, 'Reports'),
    `<path d="M291 114 V156 H352" fill="none" stroke="${INK}" stroke-width="2"/><polygon points="362,156 351,150.5 351,161.5" fill="${INK}"/>`, t(372, 161, 'ignored: doesn’t belong in these books', { size: 14, fill: GREY, anchor: 'start' }),
  ].join('')),
  balance: svg(130, [
    box(10, 20, 200, 84, 'Your books say', ['464,960']), t(232, 69, '+', { size: 26 }), box(254, 20, 200, 84, 'Not at the bank yet', ['cheque of 6,500'], { fill: '#fdeee8', stroke: '#f0b9a5' }), t(476, 69, '=', { size: 26 }), box(498, 20, 212, 84, 'Your bank says', ['471,460'], DARK),
  ].join('')),
  sell: svg(190, [
    box(10, 20, 140, 76, 'Estimate', ['an offer']), arrow(150, 58, 206, 58, 'yes'), box(208, 20, 140, 76, 'Draft invoice', ['you can edit']), arrow(348, 58, 412, 58, 'issue', { color: WARM }), box(414, 20, 130, 76, 'Unpaid', ['counts as income'], MINT), arrow(544, 58, 598, 58, 'pay'), box(600, 20, 110, 76, 'Paid', [], DARK),
    arrow(80, 96, 80, 136), box(10, 138, 140, 42, 'Declined'), arrow(479, 96, 479, 136, 'after the due date', { dx: 12, dy: 5, anchor: 'start' }), box(414, 138, 130, 42, 'Overdue', [], { fill: '#fdeee8', stroke: '#f0b9a5' }),
  ].join('')),
  correct: svg(410, [
    box(190, 10, 340, 48, 'Something is wrong on it', [], DARK), arrow(360, 58, 360, 88),
    box(190, 90, 340, 52, 'Is it still a draft?'), arrow(530, 116, 588, 116, 'yes'), box(590, 90, 120, 52, 'Edit it', [], MINT), arrow(360, 142, 360, 178, 'no', { dx: 12, dy: 5, anchor: 'start' }),
    box(190, 180, 340, 52, 'Was any of it paid or credited?'), arrow(530, 206, 588, 206, 'no'), box(590, 180, 120, 52, 'Void it', [], MINT), arrow(360, 232, 360, 268, 'yes', { dx: 12, dy: 5, anchor: 'start' }),
    box(190, 270, 340, 52, 'Who sent it?'), arrow(240, 322, 240, 358, 'you', { dx: 12, dy: 5, anchor: 'start' }), arrow(480, 322, 480, 358, 'a vendor', { dx: 12, dy: 5, anchor: 'start' }), box(125, 360, 230, 44, 'Credit note', [], MINT), box(365, 360, 230, 44, 'Vendor credit', [], MINT),
  ].join('')),
  tax: svg(130, [
    box(10, 20, 200, 84, 'Tax you charged', ['on invoices: 249.60']), t(232, 69, '−', { size: 26 }), box(254, 20, 200, 84, 'Tax you paid', ['on bills: 127.50']), t(476, 69, '=', { size: 26 }), box(498, 20, 212, 84, 'To pay', ['122.10'], DARK),
  ].join('')),
  double: svg(200, [
    box(200, 10, 320, 50, 'Groceries, 2,350, from Cash', [], DARK), arrow(270, 60, 180, 98), arrow(450, 60, 540, 98), box(40, 100, 280, 84, 'Groceries goes up', ['debit 2,350'], MINT), box(400, 100, 280, 84, 'Cash goes down', ['credit 2,350'], { fill: '#fdeee8', stroke: '#f0b9a5' }), t(360, 149, '=', { size: 28 }),
  ].join('')),
};
