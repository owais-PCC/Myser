// Privacy, terms, refunds and deleting (ADR-045). What they say must stay true: change them together with what the software does.
import { COMPANY } from './company.mjs';

const write = COMPANY.email ? `<a href="mailto:${COMPANY.email}">${COMPANY.email}</a>` : '<strong>(email address not added yet)</strong>';
const who = `${COMPANY.name}${COMPANY.address ? `, ${COMPANY.address}` : ''}`;
const list = (...items) => `<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>`;

export const LEGAL = [
  {
    path: '/privacy', title: 'Privacy policy', text: 'What Myserly stores about you, why, who else handles it, and how to delete it.',
    body: `<p class="lead">You enter private things in Myserly. We store them so that the software works for you. We don’t sell them, we show no advertising, and we don’t follow you around the internet.</p>
<h2>Who is responsible</h2><p>${who}, the maker of Myserly. Write to ${write}.</p>
<h2>What we store</h2>${list(
  '<strong>Your login:</strong> your name, email address, the address of your profile picture and your account number at Google. We get them from Google when you sign in. We never get your Google password, and we can’t see your mail, files or contacts.',
  '<strong>Your books:</strong> everything you or the people you share with enter: amounts, accounts, budgets, invoices, bills, the names and details of customers and vendors, and lines of bank statements you bring in.',
  '<strong>Invitations:</strong> the email address of each person you invite, and a record of the emails we sent them.',
  '<strong>Receipts:</strong> the photos and PDFs you attach.',
  '<strong>Sign-ins:</strong> when you signed in, your internet address, and the kind of browser or phone. This protects your login.',
  '<strong>Your plan:</strong> which one you have, your payments, and the transaction numbers you give us.',
  '<strong>A history of changes</strong> in your books: who did what, and when.',
  '<strong>Technical records</strong> of requests and errors, kept for a few days to find faults.',
)}
<h2>What stays on your phone or computer</h2>${list(
  'The Android app reads the text on a receipt on the phone itself. The picture is only sent to us when you attach it. The part that reads the text comes from Google and may send Google technical information about how it runs, but not the picture or its text.',
  'A receipt you share to the Android app from another app waits on the phone until you record it or remove it. Signing out leaves it there. Deleting your login in the app, or the app itself, removes it.',
  'Your browser reads Excel, CSV and PDF statements. We store the lines, not the file.',
  'We use one cookie, which keeps you signed in. Your browser also remembers small choices, such as the books you opened last.',
)}
<h2>Why we use it</h2><p>To run Myserly for you, as agreed in the <a href="/terms">terms</a>; to keep it safe and working; to take payments; and to follow the law. We use it for nothing else.</p>
<h2>Who else can see it</h2>${list(
  '<strong>The people you invite</strong> to your books. You choose what each of them may see and do. If you mark an expense as private, they still see its date, its amount, the account it was paid from and that it is yours.',
  '<strong>Brevo</strong> delivers the emails we send, such as invitations. It gets the address and the text of the email.',
  '<strong>Cloudflare</strong> runs our servers, database and storage.',
  '<strong>Google</strong> signs you in.',
  '<strong>Stripe</strong> takes card payments, where we offer them. You enter the card on Stripe’s page, and we never see its number.',
  '<strong>Our own team:</strong> in the software, we see your name, email address, plan and payments, but can’t open your books. A few people who look after the database could technically reach more. They only do so to repair a fault, or if the law requires it.',
  '<strong>Authorities,</strong> only when the law obliges us.',
)}<p>These companies may handle data in other countries than yours.</p>
<h2>How long we keep it</h2><p>As long as you have a login. If you stop paying, nothing is deleted, and you can still see and download your books. When you <a href="/delete-account">delete your login or books</a>, they go from our systems within a day. Safety copies of the database may hold them for up to 30 more days. We keep records of payments for as long as tax law requires.</p>
<h2>Your rights</h2><p>You can see and correct your data in Myserly, download it as files, and delete it. Depending on where you live, you may have more rights, for example to object or to complain to a data protection authority. In Australia that is the Office of the Australian Information Commissioner. Write to us first if you can: ${write}.</p>
<h2>Customers and vendors in your books</h2><p>If you enter other people’s details, you decide what is stored about them, and you are responsible for being allowed to. We only store it for you.</p>
<h2>Safety</h2><p>Everything travels encrypted. Receipts can only be opened by people who can open the books. No system is perfectly safe. If something happens that puts your data at risk, we will tell you and the authorities as the law requires.</p>
<h2>Children</h2><p>Myserly is not made for children under 16.</p>
<h2>Changes</h2><p>If we change something important, we say so in Myserly before it counts.</p>`,
  },
  {
    path: '/terms', title: 'Terms', text: 'The agreement between you and us when you use Myserly.',
    body: `<p class="lead">These are the rules for using Myserly. By using it, you agree to them.</p>
<h2>Who we are</h2><p>${who}. Write to ${write}.</p>
<h2>What Myserly does</h2><p>It helps you record money, write invoices and see reports. It is not a bank, it doesn’t move money, and it doesn’t give tax, legal or investment advice. Check tax figures with an accountant before you file them.</p>
<h2>Your login</h2>${list('You must be at least 18, or have the consent of a parent or guardian.', 'You are responsible for what happens with your login, and for whom you invite.', 'What you enter must be lawful, and you must be allowed to enter it.')}
<h2>Your data is yours</h2><p>You own what you enter. We only use it to run Myserly for you, as the <a href="/privacy">privacy policy</a> says. You can download it at any time, even without a plan.</p>
<h2>Free month and plans</h2>${list(
  'The first month is free and needs no card. You choose which plan to try, and can change it during the month. After it, you need a plan to add or change anything. Without one, your books can still be seen and downloaded.',
  'Before you pay, you see the price and what the plan includes.',
  '<strong>By card,</strong> a plan renews every month or year until you cancel. You can cancel at any time under <strong>Your plan</strong>, and keep what you paid for.',
  '<strong>By bank or wallet,</strong> a plan starts when we have seen the money, and doesn’t renew by itself.',
  'If a payment is late, everything keeps working for 7 days.',
  'If we change a price, it counts from your next period, and we tell you at least 30 days before.',
)}<p>For money back, see <a href="/refunds">refunds</a>.</p>
<h2>What isn’t allowed</h2>${list('Breaking into Myserly, overloading it or getting around its limits', 'Fraud, or hiding where money comes from', 'Selling Myserly on as your own')}<p>If someone does this, we may stop their access. Where we can, we warn them first and let them download their books.</p>
<h2>If something goes wrong</h2><p>We work carefully, but can’t promise that Myserly is always available or free of mistakes. Keep your own copies of what you must keep by law. As far as the law allows, we don’t pay for indirect losses, such as lost profit, and we pay at most what you paid us in the last 12 months.</p>
<p><strong>Nothing here takes away rights that the law gives you and that can’t be given up,</strong> such as the guarantees of the Australian Consumer Law.</p>
<h2>Ending</h2><p>You can <a href="/delete-account">delete your login</a> at any time. If we ever close Myserly, we tell you at least 60 days before, so that you can download your books, and pay back what you paid for the time after.</p>
<h2>Changes and disputes</h2><p>If we change something important here, we say so in Myserly at least 30 days before. If there is a disagreement, write to us first, so that we can solve it together.</p>`,
  },
  {
    path: '/refunds', title: 'Refunds', text: 'When you get your money back for a Myserly plan, and how to ask.',
    body: `<p class="lead">Try Myserly free for a month before you pay. If you pay and it isn’t right for you, tell us.</p>
<h2>The first 14 days</h2><p>Within 14 days of your first payment for a plan, we pay all of it back. You don’t need a reason.</p>
<h2>After that</h2>${list('If you cancel a plan, you keep it until the end of the time you paid for. We don’t pay back the rest.', 'If a yearly plan renewed and you didn’t want that, write to us within 14 days, and we pay it back.', 'If you were charged twice, or by mistake, we always pay it back.')}
<h2>How to ask</h2><p>Write to ${write} from the email address you sign in with. Say when you paid and, for a bank or wallet payment, the transaction number. We answer within 3 working days. The money goes back the way it came, and banks can take up to 10 working days to show it.</p>
<h2>Your rights by law</h2><p>If Myserly has a serious fault, the law may give you more than this page does. In Australia, our services come with guarantees that can’t be excluded under the Australian Consumer Law.</p>`,
  },
  {
    path: '/delete-account', title: 'Delete your login and data', text: 'How to delete your Myserly login, your books and everything in them.',
    body: `<p class="lead">You can delete your Myserly login and data yourself, at any time. You don’t need the phone app for it.</p>
<h2>On this website</h2><ol><li><a href="/signin">Sign in</a> with the Google account you use for Myserly.</li><li>Open <strong>Settings</strong> and scroll to the bottom.</li><li>Open <strong>Delete books or login</strong>, then choose <strong>Delete my login</strong>.</li><li>Type <strong>delete</strong>, then choose <strong>Delete permanently</strong>.</li></ol>
<h2>In the phone app</h2><p>Open <strong>More</strong>, then <strong>Settings and members</strong>. At the bottom, open <strong>Delete books or login</strong>, then choose <strong>Delete my login</strong>.</p>
<h2>If you can’t sign in</h2><p>Write to ${write} from the email address of your login. We check that it is yours and delete it within 30 days.</p>
<h2>What is deleted</h2>${list('Your login, sign-ins and plan. A plan paid by card is cancelled.', 'Every set of books that only you can open, with all transactions, invoices, contacts and receipts.')}<p>It goes within a day. Safety copies of the database may hold it for up to 30 more days. <strong>It can’t be undone,</strong> so download first what you want to keep.</p>
<h2>What stays</h2>${list('Books you share with others stay with them, with the entries you made there.', 'Records of payments you made to us, for as long as tax law requires.')}
<h2>Only some of it</h2><p>In the same place you can delete one set of books and keep your login. Single entries and receipts can be removed in the books themselves. A removed entry no longer counts, but the history of the books keeps a record of it, as accounting requires.</p>`,
  },
];
