---
title: Invoice a customer and get paid
part: Run a business
summary: Write an invoice, issue it, send it as a PDF, and record the payment when it arrives.
---
An invoice asks a customer to pay. The moment you **issue** it, it counts as income and the customer owes you, even before they pay.

## 1. Write it

Choose **New**, then **Invoice**.

{{shot web-invoice-new | An invoice for 20 bags of coffee.}}

1. Choose the **customer**.
2. Describe what you sold, how many, and the **unit price**.
3. Choose the **tax** for the line, if you charge it. Myserly works out the amount.
4. **Add a line** for the next thing.
5. Choose **Save draft**.

Leave the invoice number empty: it gets the next one. Tick **Prices include tax** if you type prices with the tax already in them.

## 2. Check it, and issue it

{{shot web-invoice-draft | A draft counts nowhere yet.}}

1. **Delete** it if you don't want it. A draft is the only invoice that can be deleted.
2. **Edit** it as often as you like.
3. **Issue invoice** when it is right. It gets its number, and counts from its date.

{{shot web-invoice-issue | After this, the invoice can't be changed.}}

This is on purpose. Your customer has a copy, and yours must stay the same. [Lesson 15](15-corrections.html) shows how to correct one.

## 3. Send it

{{shot web-invoice | The issued invoice, with its number.}}

1. **Void** cancels it. This only works while nothing has been paid.
2. **Credit** takes something off it.
3. **Print or PDF** gives you the page to send to your customer.
4. **Record payment** when the money arrives.

On the phone, the share button (number 1 below) sends the PDF by WhatsApp, email or anything else.

{{phones phone-invoices, phone-invoice, phone-invoice-more | Invoices on the phone.}}

## 4. Record the payment

{{shot web-payment | The customer also has an older invoice open.}}

1. Type how much was paid. It can be less than what is due.
2. Choose the **date** it arrived.
3. Choose the account it was **paid into**.
4. Choose **Save**.

If one payment covers several invoices, fill in the amount next to each. If you import bank statements, Myserly suggests the invoice for a payment of exactly that amount.

**Recorded a payment by mistake?** Open the invoice and delete the payment. The invoice is unpaid again.

## See who is late

{{shot web-invoices | The list of invoices.}}

1. Filter by **status**: draft, unpaid, overdue, paid or void.
2. **Overdue** means the due date has passed.
3. **New invoice** starts another one.

:::note
**Paid on the spot?** If a customer pays at once and doesn't need an invoice, choose **New**, **Income**. That is enough.
:::

:::practice
In **Practice shop**, today:

1. Invoice **First Customer**: description `Consulting`, quantity `2`, unit price `100`, with your sales tax. Save and issue it.
2. Record a payment of `120` into **Cash**.

**You should see** a total of 220, and **100** still due.
:::
