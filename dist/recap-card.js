import { amount, categoryFor } from './model.js?v=5';

function fitText(context, value, limit) {
  if (context.measureText(value).width <= limit) return value;
  const characters = Array.from(value);
  while (characters.length && context.measureText(characters.join('') + '…').width > limit) characters.pop();
  return characters.join('') + '…';
}

export async function recapCard(recap) {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  const ink = '#111';
  const white = '#fff';

  context.fillStyle = '#e9e9e9';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = ink;
  context.fillRect(53, 58, 1000, 1266);
  context.fillStyle = white;
  context.fillRect(40, 40, 1000, 1266);
  context.lineWidth = 5;
  context.strokeStyle = ink;
  context.strokeRect(40, 40, 1000, 1266);
  context.fillStyle = ink;
  context.fillRect(42, 42, 996, 370);

  function text(value, x, y, font, color = ink, maxWidth = 892) {
    context.fillStyle = color;
    context.font = font;
    context.fillText(fitText(context, value, maxWidth), x, y);
  }

  text(recap.sample ? 'OUTFLOW WRAPPED · SAMPLE RECAP' : 'OUTFLOW WRAPPED', 94, 113, '800 29px "DM Sans"', white);
  text(recap.label, 94, 214, '400 76px "DM Serif"', white);
  text('TOTAL SPENDING', 94, 276, '750 23px "DM Sans"', white);
  text(amount(recap.total), 89, 365, '900 82px "DM Sans"', white);

  const rows = [
    ['Daily average', amount(recap.daily)],
    ['Biggest expense', recap.biggest ? amount(recap.biggest.cents) : '—'],
    ['Top merchant', recap.topMerchant ? recap.topMerchant.label : '—'],
    ['Top category', recap.category?.label ?? '—'],
    ['Spending days', `${recap.spendingDays} of ${recap.days}`],
    ['Busiest weekday', recap.busiestDay ?? '—'],
  ];
  for (const [index, [label, value]] of rows.entries()) {
    const y = 508 + index * 108;
    text(label, 94, y, '700 27px "DM Sans"', '#454545', 235);
    text(value, 339, y, '850 45px "DM Sans"', ink, 645);
    context.strokeStyle = '#d7d7d7';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(94, y + 29);
    context.lineTo(988, y + 29);
    context.stroke();
  }

  const caption = recap.biggest ? recap.biggest.merchant || recap.biggest.note || categoryFor(recap.biggest.category).label : '';
  text(caption ? `Biggest expense: ${caption}` : `${recap.count} recorded expenses`, 94, 1194, '650 28px "DM Sans"', '#454545');
  text(`${recap.noSpend} no-spend ${recap.noSpend === 1 ? 'day' : 'days'}`, 94, 1247, '800 27px "DM Sans"');

  const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('PNG export unavailable');
  return new File([png], `outflow-wrapped-${recap.sample ? 'sample-' : ''}${recap.period}.png`, { type: 'image/png' });
}
