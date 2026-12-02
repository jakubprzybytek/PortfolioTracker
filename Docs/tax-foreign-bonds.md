# Tax rules: foreign bonds (Polish tax resident, foreign broker)

How a Polish tax resident settles foreign bonds held at a foreign broker (IBKR: no PIT-8C, no Polish payer), outside IKE/IKZE. Collected 2026-12-02 for the app's tax views. **Not tax advice**; each rule names its source and how strong it is:

- **Statute**: the PIT Act (ustawa o podatku dochodowym od osób fizycznych), consolidated text [Dz.U. 2026 poz. 592](https://api.sejm.gov.pl/eli/acts/DU/2026/592/text.pdf) (17 April 2026). Binding.
- **MF**: [Broszura informacyjna do PIT-38 za 2025 r.](https://podatki.gov.pl/media/g5ebnm2e/broszura-do-pit-38-za-2025-r.pdf), Ministry of Finance, December 2025. Official guidance.
- **Treaty**: [US–Poland income tax convention, 1974](https://www.irs.gov/pub/irs-trty/poland.pdf). Binding.
- **KIS**: an individual ruling of the Director of KIS. Binding only for its applicant, but shows the tax office's reading.
- **Secondary**: blogs and portals. Useful, not authoritative.

## Settled rules

### R1. Exchange rate: NBP mid rate of the last working day before the income or cost

Income and costs in a foreign currency are converted at the NBP average (table A) rate of the last working day before the day the income arises or the cost is incurred. Foreign tax paid: the day before it was paid.

- Statute, art. 11a ust. 1–3: "według kursu średniego walut obcych ogłaszanego przez Narodowy Bank Polski z ostatniego dnia roboczego poprzedzającego dzień uzyskania przychodu".
- MF brochure, p. 1 (the same rule for PIT-38).

### R2. A trade's day is its settlement day, not its trade date

Sale income arises when ownership passes to the buyer, which is settlement (T+1 for US Treasuries and US markets since 28.05.2024; T+2 in Europe). The same day counts for the purchase cost and for the commissions. So the rate is the NBP rate of the working day before **settlement**.

- Statute, art. 17 ust. 1ab pkt 1: income from a sale of securities "powstaje w momencie przeniesienia na nabywcę własności".
- KIS [0114-KDIP3-1.4011.1149.2023.1.AK](https://eureka.mf.gov.pl/informacje/podglad/582671), 29.03.2024 (US shares via a foreign broker, no PIT-8C): bought 02.10.2023, settled 04.10.2023 → cost at the rate of 03.10.2023; sold 06.10.2023, settled 11.10.2023 (a US settlement holiday in between) → income at the rate of 10.10.2023. The applicant's position was found "prawidłowe". The question of which settlement calendar applies was left to a separate decision.
- Secondary, the same rule: [marciniwuc.com, foreign broker](https://marciniwuc.com/czy-dobrze-liczysz-podatek-od-transakcji-u-zagranicznego-brokera/) ("Dzień realizacji zlecenia … NIE JEST dniem uzyskania przychodu"), [rankia.pl](https://rankia.pl/przewalutowanie-u-brokera-i-kurs-nbp-do-pit-38-jak-liczyc-usd-i-eur/).

### R3. A sale before maturity: PIT-38 section C, 19 % of the gain, FIFO, PIT/ZG

- A sale of a bond is a disposal of a security: art. 17 ust. 1 pkt 6 lit. a, taxed at 19 % of the gain under art. 30b ust. 1 pkt 1 (Statute).
- Cost: what was paid for the bond, deductible when it is sold **or redeemed**. Art. 23 ust. 1 pkt 38: "wydatki takie są jednak kosztem uzyskania przychodu z odpłatnego zbycia tych … papierów wartościowych, z wykupu przez emitenta obligacji" (Statute).
- FIFO, separately for each securities account, when the units sold can't be identified: art. 24 ust. 10 (Statute).
- Foreign tax on such gains is credited up to the Polish tax on them, under art. 30b ust. 5a–5b (Statute). A PIT/ZG is filed for each country with such income: "Załącznik PIT/ZG należy złożyć odrębnie dla każdego państwa, w którym uzyskano dochód" (MF brochure, p. 10). Countries with a loss need none (Secondary, marciniwuc.com). PIT/ZG covers only the art. 30b income (sales), not section G (MF brochure, p. 10).
- Commissions: a sale's commission in full; a purchase's commission pro rata to the units sold (Secondary, marciniwuc.com).

### R4. Coupons: 19 % of the gross coupon, PIT-38 section G, foreign tax credited up to 19 %

- Interest on securities is capital income: art. 17 ust. 1 pkt 3. It is taxed at a flat 19 % under art. 30a ust. 1 pkt 2, on the whole coupon with no costs deducted (art. 30a ust. 6). All three are Statute.
- With no Polish payer, the taxpayer declares the tax: art. 45 ust. 3b (Statute). In PIT-38 section G, field 47 for foreign income, field 48 for the tax paid abroad, and field 49 for the difference (MF brochure, p. 8).
- Foreign tax is credited up to 19 % of that income: art. 30a ust. 9 (Statute). Tax withheld above 19 % is lost.
- Rounding: the flat tax on interest is rounded **up to the full grosz** (art. 63 § 1a Ordynacja podatkowa, quoted in MF brochure, p. 8).
- Rate day: the working day before the coupon is received (R1). Currency: the bond's (Secondary, [marciniwuc.com, foreign dividends and interest](https://marciniwuc.com/jak-rozliczyc-zagraniczne-dywidendy-i-odsetki/)).
- A year with coupons but no sale goes on PIT-36, not PIT-38 (Secondary, marciniwuc.com).

### R5. Redemption of a coupon bond at maturity is not a sale: section G, flat 19 %, its own formula

This is the most important rule here, and the articles we started from missed it.

- Redemption by the issuer of bonds with periodic payments is its own source of income: art. 17 ust. 1 pkt 3a, "wykup przez emitenta obligacji, od których są należne świadczenia okresowe" (Statute).
- It is taxed at the flat 19 %: art. 30a ust. 1 pkt 2a. It is **not** taxed under art. 30b, so it doesn't go in section C (Statute). The MF brochure lists it in section G: "z odsetek i dyskonta od papierów wartościowych oraz z wykupu przez emitenta obligacji, od których są należne świadczenia okresowe" (p. 8).
- The income: "różnica między kwotą uzyskaną z wykupu obligacji wraz ze świadczeniami uzyskanymi za ostatni okres przed wykupem tych obligacji a wydatkami poniesionymi na objęcie lub nabycie tych obligacji na rynku pierwotnym lub wtórnym". The **last coupon paid with the redemption is part of the redemption income**, not a separate coupon. Art. 24 ust. 24 (Statute).
- FIFO when the bonds can't be identified, separately per account: art. 30a ust. 4 (Statute).
- A redemption at a loss gives no loss to set against sales, since section G has no losses. Secondary: [egospodarka.pl](https://www.podatki.egospodarka.pl/166070,Poniosles-strate-z-tytulu-umorzenia-obligacji-Podatku-nie-umniejszysz,1,70,1.html).
- Accrued interest paid at purchase is left out of the redemption cost "w części w jakiej odsetki te nie podlegają opodatkowaniu lub są zwolnione z podatku" (art. 24 ust. 24, Statute). The coupon received after the purchase is taxed in full (R4), so the accrued interest paid appears to stay in the cost. **How to read this clause is not confirmed** (see O2).

### R6. Bills and zero-coupon bonds: the discount is flat-rate interest

- Art. 30a ust. 1 pkt 2a covers only bonds "od których są należne świadczenia okresowe". The discount of a bill or zero-coupon bond is "odsetki (dyskonto) od papierów wartościowych" under art. 17 ust. 1 pkt 3, taxed under art. 30a ust. 1 pkt 2 in section G. FIFO under art. 30a ust. 4 (Statute; MF brochure, p. 8).
- A bill sold before maturity is a sale (R3).
- How to compute the discount on a bill bought on the secondary market (redemption − purchase price is the natural reading) isn't spelled out in the sources read.

### R7. US issuers: no US tax on interest or on gains

- Treaty art. 12(1): "Interest arising in a Contracting State and paid to a resident of the other Contracting State shall be exempt from tax by the first-mentioned Contracting State". Art. 12(4): interest includes "income from bonds, debentures, Government securities, notes". Gains on sales: art. 14(1), exempt in the other state (Treaty).
- US domestic law, which applies anyway: "Interest and original issue discount that qualifies as portfolio interest is exempt from chapter 3 withholding". Short-term obligations (183 days or less) are not subject to chapter 3 withholding either. Source: IRS [Publication 515](https://www.irs.gov/publications/p515).
- The 2013 treaty never came into force: the [IRS treaty page](https://www.irs.gov/businesses/international-businesses/poland-tax-treaty-documents) lists only the 1974 one, and Secondary sources agree. So US coupons should carry no withholding, and the full 19 % is due in Poland.

### R8. German issuers: no withholding on plain bonds

- Interest paid to non-residents on plain bonds (not convertible, not profit-sharing, not over-the-counter) is generally free of German withholding. Secondary: [PwC tax summaries](https://taxsummaries.pwc.com/germany/corporate/withholding-taxes), [Clearstream market guide](https://clearstream.com/clearstream-en/res-library/market-coverage/debt-securities-rates-eligibility-availability-of-relief-etc-germany-ceu--1312838) (0 % / 26.375 %). The 26.375 % in the marciniwuc.com example applies to the exception categories.

## Open questions

### O1. Accrued interest received when selling before maturity: sale proceeds or interest?

- Secondary: [odpowiedziprawne.pl](https://www.odpowiedziprawne.pl/-sprzedaz-zagranicznych-obligacji-a-przychod-w-pit) cites KIS 0113-KDIPT2-3.4011.676.2020.3.AC (04.11.2020). According to that article, accrued interest that is part of the sale price is settled as part of the sale, under art. 30b. The ruling itself wasn't read: Eureka's search couldn't be used from here.
- The statute has a separate rule for redemption (R5) but none for accrued interest in a sale. The price agreed, accrued interest included, is the sale's proceeds. Polish brokers' PIT-8C treat it the same way (Secondary).
- **Working reading:** the dirty price, accrued interest included, is the proceeds (section C). The accrued interest paid at purchase is part of the cost (art. 23 ust. 1 pkt 38). To settle it for good, read KIS 0113-KDIPT2-3.4011.676.2020.3.AC on eureka.mf.gov.pl, or ask for an individual ruling.

### O2. Accrued interest paid at purchase, when the bond is held to redemption

- The clause in art. 24 ust. 24 (R5) seems to keep it in the cost when the coupon was taxed in full. No ruling read confirms this.

### O3. Currency gains on foreign cash held at the broker

- Art. 24c (exchange differences) applies to business activity (Secondary). Buying currency for PLN gives no income. Per [rankia.pl](https://rankia.pl/przewalutowanie-u-brokera-i-kurs-nbp-do-pit-38-jak-liczyc-usd-i-eur/), KIS 0112-KDIL2-2.4011.86.2026.1.MM (31.03.2026) treated repeated buying and selling of dollars as "other sources" income (art. 10 ust. 1 pkt 9, PIT-36). That ruling wasn't read.
- Currency gains on a security are already inside its result, because cost and proceeds are converted on their own days (Secondary, rankia.pl). No settled rule for cash held between a coupon and the next purchase.

## What this means for the app (to decide)

1. **Settlement date (R2):** the IBKR import books trades on the trade date (`Date/Time`), so the NBP rate is the day before the trade. It should be the day before settlement.
2. **Redemptions (R5):** the Sales page's PIT-38 summary counts redemptions with sales (section C). A coupon bond's redemption belongs in section G, and its final coupon goes with it. A Polish bond's redemption at a Polish broker is taxed by the payer.
3. **Accrued interest received at sale (O1):** the IBKR import books "Sales Accrued Interest" as INTEREST. Under the working reading it belongs in the sale's proceeds.
4. **Section G summary (R4–R6):** coupons, redemptions and discounts with the foreign tax paid, per year. Not shown anywhere yet.
