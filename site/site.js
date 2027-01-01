import { shine } from './light.js';

const canvas = document.querySelector('[data-light]');
if (canvas) shine(canvas);

// Someone who has books here goes straight to them.
if (localStorage.getItem('myser.last-entity')) {
  for (const a of document.querySelectorAll('[data-enter], [data-start]')) { a.href = '/open'; a.textContent = 'Open my books'; }
}

const choice = (name) => document.querySelector(`input[name=${name}]:checked`)?.value;
function prices() {
  const period = choice('period');
  for (const el of document.querySelectorAll('[data-usd-month]')) el.textContent = el.getAttribute(`data-${choice('currency').toLowerCase()}-${period}`);
  for (const el of document.querySelectorAll('[data-period]')) el.textContent = `a ${period}`;
}
if (choice('period')) {
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Karachi') document.querySelector('input[value=PKR]').checked = true;
  for (const input of document.querySelectorAll('.toggle input')) input.addEventListener('change', prices);
  prices();
}
