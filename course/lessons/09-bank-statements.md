---
title: Bring in a bank statement
part: Your bank
summary: Import an Excel, CSV, PDF or OFX file from your bank, and confirm the lines instead of typing them.
---
Your bank already wrote down everything that went through your account. Download that list, bring it in, and confirm it. This saves the most work of anything in Myserly.

{{diagram bank | Nothing reaches your books until you confirm it.}}

Myserly never asks for your bank password, and it doesn't connect to your bank. You download the file yourself.

## 1. Get the file from your bank

Sign in to your bank's website or app and look for **Statement**, **Download** or **Export**. Choose the first one of these that your bank offers:

| File | Ends in | How well it works |
|---|---|---|
| OFX or QFX | .ofx, .qfx | Best. Made for this. |
| Excel | .xlsx, .xls | Very well. |
| CSV | .csv | Very well. |
| PDF | .pdf | Well, if it was downloaded. A scan or a photo can't be read. |

## 2. Choose the file

Open **Bank** and choose **Import statement** (the first time: **Choose a file**). On the phone: **More**, **Bank statements**.

{{shot web-bank-file | Myserly shows what it understood before it does anything.}}

1. Say **which account** the statement is for.
2. Look at the **first lines**. Are the dates right? Does money out have a minus?
3. If something is wrong, choose **Something looks wrong** and correct it. Myserly remembers this for the next file.
4. Choose **Bring in**.

When the file has a balance on each line, Myserly checks the sums. "Every line fits the running balance" means that nothing was misread.

{{shot web-bank-columns | Something looks wrong: say what each column means.}}

A PDF may have a **password**. Your bank sets it, and usually tells you what it is in the email. The PDF is opened on your own device. Only its text is sent to Myserly, never the file or its password.

## 3. Go through the lines

{{shot web-bank-review | Eleven lines: nine are ready, two need a category.}}

1. **Confirm** takes all lines that are ready in one go. Look them over first.
2. Choose a **category** where there is none. Next time, Myserly suggests it for the same shop.
3. The **three dots** hold the rarer choices.

A line can be ready for two reasons. **In your books** means that you typed it earlier, and Myserly found it: it is only ticked off, not added again. Otherwise it has a category, and becomes a new expense or income. If a suggestion is wrong, choose **Not this**.

{{shot web-bank-more | The three dots of a line.}}

- **Transfer**, when the money went to another account of yours.
- **Add with details**, to split it, attach a receipt or change the name.
- **Ignore**, when it doesn't belong in these books.

{{phones phone-bank-choose, phone-bank-file, phone-bank | The same three steps on the phone: the account and the file, what was understood, and the lines.}}

## Good to know

- **The same days twice?** That's fine. Lines that were in an earlier file are left out.
- **The wrong file?** Open **Imported files** and choose **Take back**. Lines you already added stay.
- **Confirmed by mistake?** Open **Done** and choose **Undo**.
- **How much at once?** Up to 2,000 lines. For more, download a shorter period.
- **Business books:** a line with exactly the amount of an unpaid invoice or bill is offered as its payment.

:::practice
Download the practice statement: [practice-statement.csv](files/practice-statement.csv). In **Practice home**:

1. Add a bank account named `Statement bank`. Set its balance to `20,000` at the end of `30 November 2026`.
2. Import the file for that account. Choose **Bring in 6 lines**.
3. Give each line a category: the salary is **Salary**, the two grocers **Groceries**, electricity **Utilities**, the cinema **Entertainment**, and the SMS charge **Other**.

**You should see** "Everything is dealt with", and **58,520** in Statement bank.
:::
