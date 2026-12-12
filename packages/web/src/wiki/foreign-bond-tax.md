# Tax on foreign bonds

How a Polish tax resident pays tax on bonds held at a foreign broker (IBKR), outside IKE/IKZE, and how the [Tax page](#/tax) works it out. Not tax advice: the rules come from the PIT Act, the Ministry of Finance's PIT-38 brochure and individual rulings of the tax office (KIS), listed at the end.

## In short

At a Polish broker, the broker withholds the tax on coupons and redemptions and sends you a PIT-8C for sales. At a foreign broker **nobody does it for you**: you declare everything yourself, in złoty.

| What happened | Where it goes | Tax |
|---|---|---|
| You sold a bond before maturity | PIT-38 section C (+ PIT/ZG per country) | 19% of the gain; losses offset gains |
| A coupon was paid | PIT-38 section G | 19% of the whole coupon |
| A bond was redeemed at maturity | PIT-38 section G | 19% of (repaid + last coupon − what it cost); a loss counts as 0 |
| A T-bill was redeemed | PIT-38 section G | 19% of the discount |
| You spent or converted dollars or euros | PIT-36, "other sources" | your scale rate, on the exchange-rate gain |

## Converting to złoty

Every section below works in złoty. Each amount is converted at the **NBP average rate (table A) of the last working day before** the day it counts from:

- a **purchase or sale**: the day it **settles**, not the trade date. US bonds settle the next working day (T+1), European ones two days later (T+2). A sale on Thursday that settles on Friday uses Thursday's rate;
- a **coupon, redemption or interest**: the day it is paid;
- **tax withheld abroad**: the day it was withheld.

The broker's own exchange rate doesn't matter.

## Selling before maturity (section C)

Gain = what the buyer paid − what the bonds cost.

- **What the buyer paid** includes the accrued interest they paid you for the current period: it's part of the price, not a coupon.
- **What they cost**: the price you paid, the accrued interest you paid when buying, and the commissions on both trades.
- Several purchases: the oldest are sold first (FIFO).
- The two sides use **different rates** (the day before each settlement), so the exchange rate moves the result.

**Example.** Bought 5 US bonds for 5,055 USD (with interest and commission), settled 7 January; the rate on 6 January was 4.10. Sold 2 of them for 2,032.50 USD (with 12.50 USD accrued interest), commission 2 USD, settled 6 March; the rate on 5 March was 3.90.

- Proceeds: 2,032.50 × 3.90 = **7,926.75 zł**
- Costs: 2/5 of 5,055 = 2,022 USD × 4.10 = 8,290.20 zł, plus the commission 2 × 3.90 = 7.80 zł → **8,298.00 zł**
- Result: **a loss of 371.25 zł**, although in dollars the bonds gained: the dollar fell.

Gains and losses from **all countries are added together** before the 19% is charged: a loss on a US bond offsets a gain on a German one. Countries are kept apart only for **PIT/ZG**, one attachment per country with a gain (a country with a loss needs none). PIT/ZG never changes the tax, and the rules for it aren't settled:

- **Whether you need it**: the tax office said in 2025 that no PIT/ZG is attached when the treaty taxes the gain only in Poland, as the US and German treaties do; another 2025 ruling asked for one. The official e-PIT service adds one whenever you tick income from abroad.
- **Which country**: popular guides (Iwuć, Inwestomat) take the exchange's country, older rulings the broker's, some tools the issuer's. Bonds at IBKR trade off-exchange, so the app takes the **issuer's**: the first two letters of the ISIN (US, DE, FR), or set on the instrument's page for Eurobonds (codes starting XS). Change it there if you file another way.

## Coupons (section G)

Tax = **19% of the whole coupon**, before any tax withheld, converted at the rate of the day before payment. No costs are deducted.

**Example.** A 200 USD coupon, rate 3.95 → 790.00 zł, tax **150.10 zł**.

Tax withheld abroad is credited, up to 19% of the coupon, **only if it was withheld in line with the treaty**. The US–Poland treaty exempts US interest, so no US tax should be withheld on Treasuries (keep a W-8BEN at the broker). If it was, Poland doesn't credit it: you pay the full 19% here and reclaim the US tax from the IRS.

The first coupon after a purchase is taxed in full too, even the part that only gave back the accrued interest you paid: that interest counts as a cost when you sell or redeem.

## Redemption at maturity (section G, not section C)

A coupon bond held to maturity isn't "sold": its redemption is a separate kind of income, taxed at a flat 19%.

Income = **amount repaid + the last coupon − what the bonds cost** (price, accrued interest paid, commissions).

- The **last coupon belongs here**, not with the other coupons.
- Each amount is converted at the rate of the day before it was paid or received.
- A **loss counts as zero**: no tax on it, and it can't offset gains on sales.

**Example.** 10 bonds bought for 9,600 USD + 60 USD accrued interest + 6 USD commission = 9,666 USD, at 4.08 = 39,437.28 zł. At maturity: 10,000 USD repaid plus the last coupon 200 USD, both at 3.90 → 39,780 zł. Income: 39,780 − 39,437.28 = **342.72 zł**, tax **65.12 zł**.

## T-bills and zero-coupon bonds (section G)

A bill pays no coupon: you buy it below 100 and get 100 back. The income is the **discount**: what was redeemed minus what the bill cost (price and commissions), worked out **in dollars** and converted **once**, at the rate of the day before redemption. Deducting the commissions follows the statute's wording (the same "spent on acquiring" as for coupon bonds); no tax ruling settles it either way.

**Example.** Bought for 9,800 USD + 5 USD commission, redeemed at 10,000 USD: discount 195 USD × 3.90 = **760.50 zł**, tax **144.50 zł**, whatever the dollar did in between.

A bill sold before maturity is a sale (section C).

## Dollars at the broker (PIT-36)

Foreign cash is a pot with a cost in złoty:

- money coming in (a deposit, a sale, a coupon, a redemption) is added at its NBP value that day;
- money going out (paying for a bond, a fee, tax, converting to złoty or another currency) is matched against the oldest money in the pot (FIFO); the difference between its value that day and its cost is your **exchange-rate result**;
- moving the currency to your own account elsewhere realises nothing.

**Example.** You deposited 10,000 USD when the rate was 4.00 (cost 40,000 zł). You paid 5,055 USD for bonds when it was 4.10: value 20,725.50 zł, cost 20,220.00 zł, **income 505.50 zł**.

This goes on **PIT-36** as income from "other sources", at your scale rate, not on PIT-38. A deposit counts at the NBP rate; if you bought the dollars in a bank, their real cost is what you paid.

How sure is this? That converting your own currency is taxable is the tax office's steady view in rulings up to 2026, though a 2010 court judgment disagreed. That **paying for a bond with dollars** also counts rests on a single 2023 ruling, and blogs and most tax tools don't count it. A currency loss can't be carried to later years.

## How it differs from Polish bonds

| | Polish bonds at a Polish broker | Foreign bonds at a foreign broker |
|---|---|---|
| Tax on coupons and redemptions | withheld by the broker | you pay it with PIT-38 |
| Sales | broker's PIT-8C, you copy it | you work them out |
| Currency | none | every amount at NBP D-1; currency result on PIT-36 |
| Country forms | none | PIT/ZG per country with a gain (whether it's needed is disputed) |
| Foreign tax | none | credited up to 19%, only per treaty |

## In the app

On the [Tax page](#/tax):

1. Set your foreign broker's account to **I declare it myself**. Accounts with IKE or IKZE in their name are tax-free; the rest count as at a Polish broker, whose PIT-8C the [Sales page](#/sales) checks.
2. Check each bond's **country** on its instrument page (Prices → the cog). It's taken from the ISIN; Eurobonds (XS…) need it chosen.
3. Pick the year: the page shows section C with PIT/ZG per country, section G as a table (each income's proceeds, costs, income and tax in złoty; a row folds out into its amounts in their own currency, with the NBP rate where one is applied), and the PIT-36 currency result (each row folds out into how its value was set and which money in its cost came from).

What the app works out by itself:

- **Settlement day**: from the broker's statement when it has one, else the usual cycle (USD T+1 skipping US bond-market holidays, EUR T+2 skipping TARGET2 holidays).
- **Accrued interest received on a sale** ("Sales Accrued Interest" at IBKR) goes into the sale's proceeds.
- **The last coupon** (paid within 10 days of the redemption) goes into the redemption.
- **Bills**: a bond with no coupon ever paid (or a 0% coupon in its terms) is treated as a bill.
- **Tax withheld** is matched to its coupon by the bond named on it, else by the day.

Not counted: losses from past years (you may deduct them in poz. 30), your other income on the same forms. Anything the app couldn't match is listed under **Check these**.

## Sources

- PIT Act ([Dz.U. 2026 poz. 592](https://api.sejm.gov.pl/eli/acts/DU/2026/592/text.pdf)): art. 11a (NBP rate of the day before), art. 17 ust. 1ab (a sale counts when ownership passes: settlement), art. 30b (sales), art. 30a ust. 1 pkt 2 and 2a (interest, discount, redemption), art. 24 ust. 24 (redemption income with the last coupon), art. 5a pkt 12 (discount), art. 30a ust. 9 and art. 30b ust. 5a (foreign tax), art. 10 ust. 1 pkt 9 (other sources).
- Ministry of Finance, [PIT-38 brochure for 2025](https://podatki.gov.pl/media/g5ebnm2e/broszura-do-pit-38-za-2025-r.pdf): sections C and G, PIT/ZG per country, rounding.
- [US–Poland tax treaty (1974)](https://www.irs.gov/pub/irs-trty/poland.pdf), art. 12: US interest exempt.
- KIS rulings (binding only for their applicants, but they show how the tax office reads the law):
  - [0114-KDIP3-1.4011.1149.2023.1.AK](https://eureka.mf.gov.pl/informacje/podglad/582671): rate of the day before settlement;
  - [0113-KDIPT2-3.4011.676.2020.3.AC](https://eureka.mf.gov.pl/informacje/podglad/423258): accrued interest is part of the price;
  - [0115-KDIT2.4011.484.2026.1.ENB](https://eureka.mf.gov.pl/informacje/podglad/710881): US Treasuries at maturity, last coupon in the redemption, US tax against the treaty not credited;
  - [0113-KDIPT2-3.4011.298.2026.3.JŚ](https://eureka.mf.gov.pl/informacje/podglad/700476): accrued interest paid at purchase is part of the redemption cost;
  - [0115-KDIT1.4011.608.2026.1.MT](https://eureka.mf.gov.pl/informacje/podglad/716740): a redemption at a loss is no loss;
  - [0115-KDIT2.4011.483.2026.1.ENB](https://eureka.mf.gov.pl/informacje/podglad/710084): a bill's discount is converted once;
  - [0115-KDIT1.4011.235.2023.1.MR](https://eureka.mf.gov.pl/informacje/podglad/544420): paying for securities with foreign cash is a currency disposal;
  - [0112-KDIL2-1.4011.538.2025.3.DJ](https://eureka.mf.gov.pl/informacje/podglad/651403): no PIT/ZG when only Poland taxes the gain; [0112-KDIL2-1.4011.632.2025.4.MB](https://eureka.mf.gov.pl/informacje/podglad/661411): PIT/ZG asked for;
  - [0113-KDIPT2-3.4011.394.2026.2.GG](https://eureka.mf.gov.pl/informacje/podglad/701840), [0112-KDIL2-1.4011.803.2026.1.KF](https://eureka.mf.gov.pl/informacje/podglad/718062): currency results are "other sources" income.
