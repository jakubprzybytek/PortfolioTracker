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
- Gains and losses from all countries are **added together** before the 19 % is charged: "dochody te łączy się i od podatku obliczonego od łącznej sumy dochodów odlicza się kwotę równą podatkowi dochodowemu zapłaconemu za granicą" (art. 30b ust. 5a, Statute). A loss on a US bond offsets a gain on a German one. Countries are kept apart only for reporting (PIT/ZG) and for the cap on the foreign-tax credit.
- Foreign tax on such gains is credited up to the share of the Polish tax that falls on the foreign income, under art. 30b ust. 5a–5b (Statute). Gains on bonds are usually taxable only in the country of residence under the treaties, so normally no foreign tax arises. A PIT/ZG is filed for each country with such income: "Załącznik PIT/ZG należy złożyć odrębnie dla każdego państwa, w którym uzyskano dochód" (MF brochure, p. 10). Countries with a loss need none (KIS IBPBII/2/415-1184/12/AK; Secondary, marciniwuc.com, inwestomat.eu). PIT/ZG covers only the art. 30b income (sales), not section G or redemptions (MF brochure, p. 10). Whether it is needed at all, and which country it names, is not settled (see R3a); it never changes the tax.
- Commissions: a sale's commission in full; a purchase's commission pro rata to the units sold (Secondary, marciniwuc.com).
- Accrued interest is part of the price. The dirty price received on a sale, accrued interest included, is the sale's proceeds under art. 30b. The accrued interest paid at purchase is part of the cost. KIS [0113-KDIPT2-3.4011.676.2020.3.AC](https://eureka.mf.gov.pl/informacje/podglad/423258), 04.11.2020 (bonds bought and sold through a Swiss bank, no PIT-8C), "prawidłowe": "należne zbywcy odsetki zwrotne za okres, w którym on był posiadaczem obligacji … stanowią element ceny nabycia obligacji … podlegają opodatkowaniu według zasad, o których mowa w art. 30b". So the accrued interest a sale brings in is **not** a separate coupon.

### R3a. PIT/ZG for sales: whether it is needed, and which country (not settled)

Checked 2026-12-12. The statute says only "odrębnie dla każdego państwa uzyskania dochodu" and doesn't say which country a security's gain comes from. Since gains from all countries are added together (R3) and the US and German treaties tax gains only in Poland, the choice changes no tax: it matters only for what the return shows.

- **Not needed when the treaty taxes the gain only in Poland.** KIS [0112-KDIL2-1.4011.538.2025.3.DJ](https://eureka.mf.gov.pl/informacje/podglad/651403), 31.07.2025 (Dutch shares): "do zeznania rocznego PIT-38 nie dołącza się PIT/ZG". The same in a KIS written answer of 22.07.2022 (0110.KIZ.4110.27261.2022), quoted by [stockbroker.pl](https://stockbroker.pl/kiedy-i-jak-wypelnic-pit-zg-2026/).
- **Needed.** KIS [0112-KDIL2-1.4011.632.2025.4.MB](https://eureka.mf.gov.pl/informacje/podglad/661411), 10.10.2025 (US shares through a Dutch broker): "była Pani również zobowiązana dołączyć załącznik PIT-ZG". In practice the official e-PIT service adds a PIT/ZG whenever "Przychody uzyskane za granicą" is ticked.
- **Which country.** Three readings, none ruled on for bonds:
  - the exchange's country: [marciniwuc.com](https://marciniwuc.com/czy-dobrze-liczysz-podatek-od-transakcji-u-zagranicznego-brokera/) ("liczy się, gdzie sprzedawałeś"), [inwestomat.eu](https://inwestomat.eu/jak-rozliczyc-podatek-z-gieldy/) ("dotyczy on kraju giełdy"), and [podatekgieldowy.pl](https://www.podatekgieldowy.pl/docs/metodologia-podatkowa), which moved off the ISIN prefix ("wskazuje agencję numerującą instrument, nie miejsce obrotu") (Secondary);
  - the issuer's country (the ISIN prefix): other tools and guides (Secondary). Iwuć uses the issuer's country for coupons ("kraj emisji obligacji"), not for sales;
  - the broker's seat: KIS [IBPBII/2/415-1184/12/AK](https://eureka.mf.gov.pl/informacje/podglad/182910) (2012) and [1061-IPTPB3.4511.557.2016.1.PM](https://eureka.mf.gov.pl/informacje/podglad/315891) (2016), both on derivatives.
- **The app uses the issuer's country.** IBKR bonds trade over the counter, so there is no exchange country to take; the issuer's is the closest fit. It can be changed per instrument.

### R4. Coupons: 19 % of the gross coupon, PIT-38 section G, foreign tax credited up to 19 %

- Interest on securities is capital income: art. 17 ust. 1 pkt 3. It is taxed at a flat 19 % under art. 30a ust. 1 pkt 2, on the whole coupon with no costs deducted (art. 30a ust. 6). All three are Statute.
- With no Polish payer, the taxpayer declares the tax: art. 45 ust. 3b (Statute). In PIT-38 section G, field 47 for foreign income, field 48 for the tax paid abroad, and field 49 for the difference (MF brochure, p. 8).
- Foreign tax is credited up to 19 % of that income: art. 30a ust. 9 (Statute). Tax withheld above 19 % is lost.
- Only tax withheld **in line with the treaty** can be credited. US tax withheld on Treasury coupons when the treaty exempts them (e.g. no W-8BEN on file) can't be credited in Poland: the full 19 % is due, and the US tax has to be reclaimed from the IRS. KIS [0115-KDIT2.4011.484.2026.1.ENB](https://eureka.mf.gov.pl/informacje/podglad/710881), 18.09.2026 (US Treasuries, 30 % withheld): "brak jest możliwości odliczenia od obliczonego w Polsce zryczałtowanego podatku - podatku, który został pobrany w USA".
- Rounding: the flat tax on interest is rounded **up to the full grosz** (art. 63 § 1a Ordynacja podatkowa, quoted in MF brochure, p. 8).
- Rate day: the working day before the coupon is received (R1). Currency: the bond's (Secondary, [marciniwuc.com, foreign dividends and interest](https://marciniwuc.com/jak-rozliczyc-zagraniczne-dywidendy-i-odsetki/)).
- A year with coupons but no sale: PIT-36 (Secondary, marciniwuc.com), or PIT-38 section G if a PIT-38 is filed anyway (Secondary, inwestomat.eu). The two agree.

### R5. Redemption of a coupon bond at maturity is not a sale: section G, flat 19 %, its own formula

This is the most important rule here, and the articles we started from missed it.

- Redemption by the issuer of bonds with periodic payments is its own source of income: art. 17 ust. 1 pkt 3a, "wykup przez emitenta obligacji, od których są należne świadczenia okresowe" (Statute).
- It is taxed at the flat 19 %: art. 30a ust. 1 pkt 2a. It is **not** taxed under art. 30b, so it doesn't go in section C (Statute). The MF brochure lists it in section G: "z odsetek i dyskonta od papierów wartościowych oraz z wykupu przez emitenta obligacji, od których są należne świadczenia okresowe" (p. 8).
- The income: "różnica między kwotą uzyskaną z wykupu obligacji wraz ze świadczeniami uzyskanymi za ostatni okres przed wykupem tych obligacji a wydatkami poniesionymi na objęcie lub nabycie tych obligacji na rynku pierwotnym lub wtórnym". The **last coupon paid with the redemption is part of the redemption income**, not a separate coupon. Art. 24 ust. 24 (Statute).
- FIFO when the bonds can't be identified, separately per account: art. 30a ust. 4 (Statute).
- Confirmed for US Treasuries held to maturity: KIS [0115-KDIT2.4011.484.2026.1.ENB](https://eureka.mf.gov.pl/informacje/podglad/710881), 18.09.2026. The applicant wanted to tax the last coupon separately; that was "nieprawidłowe": "odsetki te jako należne za ostatni okres odsetkowy przed wykupem tych obligacji stanowiły dochód z wykupu". Coupons before the last one stay ordinary interest (R4). The purchase commission is part of the cost, because art. 30a ust. 6 (no costs) doesn't cover pkt 2a. Each amount is converted at the NBP rate of the day before it was received or paid. Also KIS [0114-KDIP3-1.4011.66.2025.1.MK1](https://eureka.mf.gov.pl/informacje/podglad/633214), 31.03.2025 (early redemption, the same rule).
- A redemption at a loss is no loss under art. 30b: it can't be set against sales, and no tax is due on the redemption. KIS [0115-KDIT1.4011.608.2026.1.MT](https://eureka.mf.gov.pl/informacje/podglad/716740), 26.10.2026 (corporate coupon bonds bought above par on the secondary market): question 1 (a loss in PIT-38 under art. 30b) "nieprawidłowe", question 2 (a negative result means no income, no tax) "prawidłowe". Secondary, the same: [egospodarka.pl](https://www.podatki.egospodarka.pl/166070,Poniosles-strate-z-tytulu-umorzenia-obligacji-Podatku-nie-umniejszysz,1,70,1.html).
- Accrued interest paid at purchase **is part of the redemption cost**. Art. 24 ust. 24 leaves it out only "w części w jakiej odsetki te nie podlegają opodatkowaniu lub są zwolnione z podatku", and a coupon received after the purchase is taxed in full (R4). KIS [0113-KDIPT2-3.4011.298.2026.3.JŚ](https://eureka.mf.gov.pl/informacje/podglad/700476), 09.07.2026 (USD bonds bought on the secondary market "plus … USD narosłe odsetki", redeemed with the last coupon): "przy ustalaniu dochodu uwzględnia się również zapłacone przy zakupie na rynku wtórnym odsetki". The same sentence is in KIS 0114-KDIP3-1.4011.66.2025.1.MK1 (above).

### R6. Bills and zero-coupon bonds: the discount is flat-rate interest

- Art. 30a ust. 1 pkt 2a covers only bonds "od których są należne świadczenia okresowe". The discount of a bill or zero-coupon bond is "odsetki (dyskonto) od papierów wartościowych" under art. 17 ust. 1 pkt 3, taxed under art. 30a ust. 1 pkt 2 in section G. FIFO under art. 30a ust. 4 (Statute; MF brochure, p. 8).
- A bill sold before maturity is a sale (R3).
- The discount is the redemption amount minus what was paid for the bill, on the primary **or secondary** market: art. 5a pkt 12, "różnicę między kwotą uzyskaną z wykupu papieru wartościowego przez emitenta a wydatkami poniesionymi na nabycie papieru wartościowego na rynku pierwotnym lub wtórnym" (Statute).
- **Unlike a coupon bond (R5), the discount is worked out in the bill's currency and converted at one rate: the NBP rate of the day before redemption.** The purchase price is not a separate cost. KIS [0115-KDIT2.4011.483.2026.1.ENB](https://eureka.mf.gov.pl/informacje/podglad/710084), 15.09.2026 (Spanish government bills in EUR, foreign broker, no payer), "prawidłowe": "przeliczeniu na złote polskie … powinna podlegać ustalona wartość dyskonta, a nie odrębnie cena nabycia papierów wartościowych i kwota wykupu". The applicant's position cites NSA II FSK 2190/23 (24.05.2024), which says the same.
- **Commissions: deducted (the owner's decision, 2026-12-08; not settled by a ruling).** Art. 30a ust. 6 bars deducting costs from flat-taxed interest, but art. 5a pkt 12 defines the discount as the redemption amount minus "wydatkami poniesionymi na nabycie", the same words art. 24 ust. 24 uses for coupon bonds, where the purchase commission counts (R5). Read alike, the commission is part of what was spent to buy the bill, not a separate cost. KIS 0115-KDIT2.4011.483.2026 doesn't mention commissions, and no ruling on them was found in Eureka (searched 2026-12-08). The cautious alternative (not deducting them) costs 19 % of the commissions.
- So a bill's złoty result has no currency effect: a USD bill bought for 9,800 USD and redeemed at 10,000 USD gives 200 USD × the rate before redemption, whatever USD did in between. The currency effect shows up in the cash instead (R9).

### R7. US issuers: no US tax on interest or on gains

- Treaty art. 12(1): "Interest arising in a Contracting State and paid to a resident of the other Contracting State shall be exempt from tax by the first-mentioned Contracting State". Art. 12(4): interest includes "income from bonds, debentures, Government securities, notes". Gains on sales: art. 14(1), exempt in the other state (Treaty).
- US domestic law, which applies anyway: "Interest and original issue discount that qualifies as portfolio interest is exempt from chapter 3 withholding". Short-term obligations (183 days or less) are not subject to chapter 3 withholding either. Source: IRS [Publication 515](https://www.irs.gov/publications/p515).
- The 2013 treaty never came into force: the [IRS treaty page](https://www.irs.gov/businesses/international-businesses/poland-tax-treaty-documents) lists only the 1974 one, and Secondary sources agree. So US coupons should carry no withholding, and the full 19 % is due in Poland. The 15 % with a W-8BEN in marciniwuc.com's dividends-and-interest article is the dividend rate (treaty art. 11), not the interest rate.

### R8. German issuers: no withholding on plain bonds

- Interest paid to non-residents on plain bonds (not convertible, not profit-sharing, not over-the-counter) is generally free of German withholding. Secondary: [PwC tax summaries](https://taxsummaries.pwc.com/germany/corporate/withholding-taxes), [Clearstream market guide](https://clearstream.com/clearstream-en/res-library/market-coverage/debt-securities-rates-eligibility-availability-of-relief-etc-germany-ceu--1312838) (0 % / 26.375 %). The 26.375 % in the marciniwuc.com example applies to the exception categories.

### R9. Converting foreign cash: "other sources" income, progressive scale, PIT-36

- KIS treats selling your own foreign currency, for złoty or for another currency, as income from "other sources" (art. 10 ust. 1 pkt 9 with art. 20 ust. 1), taxed at the progressive scale (art. 27) on PIT-36. It is not capital income and not PIT-38. The income is the proceeds minus the cost of the currency sold. Exchange differences (art. 24c) exist only in a business (art. 24c ust. 10).
  - KIS [0113-KDIPT2-3.4011.394.2026.2.GG](https://eureka.mf.gov.pl/informacje/podglad/701840), 22.07.2026: even a **one-off** sale of currency bought to keep savings in it is taxable ("nieprawidłowe" for the applicant who said it wasn't).
  - KIS [0112-KDIL2-1.4011.803.2026.1.KF](https://eureka.mf.gov.pl/informacje/podglad/718062), 04.11.2026: USD converted to other currencies and back in a private-banking account abroad, where the USD came from interest already declared in PIT-38. Income from "other sources". It rejects the older view that an individual has no exchange differences (Izba Skarbowa Warszawa IPPB1/415-639/13-4/ES, 2013).
  - KIS [0114-KDIP3-1.4011.935.2026.3.PT](https://eureka.mf.gov.pl/informacje/podglad/721570), 19.11.2026: frequent automated currency trading, the same answer.
- Buying foreign currency for złoty gives no income. The cost of currency sold is what was paid for it. FIFO is accepted ([0115-KDIT1.4011.408.2026.1.ASZ](https://eureka.mf.gov.pl/informacje/podglad/697414), 24.06.2026, private currency exchanges: a method is fine if it is reliable and applied consistently).
- **At a foreign broker, paying for securities with foreign cash also counts as disposing of that currency.** KIS [0115-KDIT1.4011.235.2023.1.MR](https://eureka.mf.gov.pl/informacje/podglad/544420), 12.05.2023 (USD account at a foreign broker), "prawidłowe". The applicant's example, accepted as a whole:
  - Bought 2,500 USD for 10,500 zł (4.20).
  - Bought shares for 2,400 USD when the NBP rate was 4.30, then sold them for 2,520 USD at 4.60.
  - Converted 2,620 USD to 12,052 zł at 4.60.
  - Shares: 1,272 zł (PIT-38). Currency: 280 zł (PIT-36), not offset against each other. The 280 zł is 240 zł on the 2,400 USD spent on shares (cost 4.20, value 4.30), plus 40 zł on the 100 USD never invested. The 2,520 USD from the sale gives 0, because its cost is its złoty value when received (4.60).
  - So foreign cash is a pool with a złoty cost. Every outflow (a conversion, or paying for a security) realises the difference between the NBP value that day and the cost. Every inflow (a sale, a coupon, a redemption) adds currency at its NBP value that day.
  - KIS [0114-KDIP3-1.4011.86.2026.2.EC](https://eureka.mf.gov.pl/informacje/podglad/687761), 17.04.2026: PLN → USD, invest at a broker, USD → PLN; the currency result is "other sources" income, separate from PIT-38.
- The 2023 ruling accepted the applicant's position without going through the arithmetic. It's the clearest worked example found, not a rule the statute spells out.
- **How sure (checked 2026-12-12):**
  - That converting your own foreign cash is "other sources" income: **high in tax office practice**. KIS has said so consistently since at least [ILPB2/4511-1-1225/15-2/WS](https://sip.lex.pl/orzeczenia-i-pisma-urzedowe/pisma-urzedowe/ilpb2-4511-1-1225-15-2-ws-okreslenie-skutkow-podatkowych-184848921) (2015), MF/Eureka [685366](https://eureka.mf.gov.pl/informacje/podglad/685366), up to the 2026 rulings above. Against it: WSA Szczecin [I SA/Sz 141/10](http://www.orzeczenia-nsa.pl/wyrok/i-sa-sz-141-10,podatek_dochodowy_od_osob_fizycznych_w_tym_zryczaltowane_formy_opodatkowania_interpretacje_podatkowe,18e92f1.html) (2010: selling privately held currency is no source of income, the same money in another currency) and Izba Skarbowa Warszawa IPPB1/415-639/13-4/ES (2013). No court judgment newer than 2013 was found either way.
  - FIFO and inflows at their NBP value that day: **medium-high**. FIFO is accepted as a reliable, consistent method; the rest follows from the pool and the 2023 example.
  - That **paying for a security with foreign cash** is a disposal of the currency: **low-medium**. It rests on the 2023 ruling's accepted example (and 687761 in outline). No blog or common tax tool works it out. Most of the app's PIT-36 rows come from this.
  - Deposits at the NBP rate: an approximation. Currency bought in a bank cost what was paid for it there.
- Neither marciniwuc.com nor inwestomat.eu treats currency results as income (checked in full, 2026-12-12). Rulings bind only their applicants.

## Open questions

- PIT/ZG: whether it is needed for treaty-exempt gains, and which country it names (R3a). No tax effect.
- Currency: whether paying for securities with foreign cash is a disposal of the currency (R9, low-medium confidence).

And the general caveat: these are KIS rulings, which bind only their applicants; administrative court judgments were checked only where a ruling cited one, plus a search on currency gains (R9).

## How the rulings were found

KIS rulings are searchable through the Eureka public API (no sign-in):

- Search: `POST https://eureka.mf.gov.pl/api/public/v1/wyszukiwarka/informacje/?size=25&page=0` with a JSON body `{"filter":{},"columns":["SYG","DT_WYD","ID_INFORMACJI","TEZA"],"searchInFullPhrase":true,"searchInContent":true,"searchInSynonyms":false,"searchQuery":"art. 24 ust. 24","warunkiDodatkowe":[]}`. To find a ruling by its signature, leave `searchQuery` empty and put `"filter":{"SYG":"<signature>"}`.
- Text: `GET https://eureka.mf.gov.pl/api/public/v1/informacje/<ID_INFORMACJI>`. The longest string field is the ruling's HTML. The page for people is `https://eureka.mf.gov.pl/informacje/podglad/<ID_INFORMACJI>`.

## In the app (2026-12-02)

Built as the **Tax** view (`core/tax/taxReport.ts`, ui.md "Tax"), for accounts set to "I declare it myself" (`AccountItem.taxMode`; IKE/IKZE by name are tax-free, the rest a Polish broker):

1. **Settlement day (R2):** `TransactionItem.settleDate` when the statement has a "Settle Date" column (the IBKR import reads it); otherwise worked out (`tax/settle.ts`): USD T+1 on the US bond market's calendar, EUR T+2 on TARGET2's, PLN T+2 at KDPW. The holdings and the Sales page still use the trade date.
2. **Redemptions (R5):** section G with the last coupon (a COUPON of the same position within 10 days), each amount at its own rate, a loss floored at 0. The Sales page's PIT-38 summary no longer counts redemptions (at a Polish broker the payer withholds the flat tax).
3. **Accrued interest received at sale (R3):** the IBKR import now books "Sales Accrued Interest" as INTEREST with the bond's ISIN; the Tax view adds such rows (by their note, within 10 days, same account and currency) to the sale's proceeds. Rows imported before (without the ISIN) are matched by day and account.
4. **Section G (R4–R6):** coupons, broker interest and dividends at 19 % of the gross; withholding tax matched by the ISIN on the TAX row (field, or named in its description) or else the one income of that day; credited up to 19 %, none for US interest (treaty).
5. **Currency (R9):** a pool per currency across the accounts you declare; every outflow but a withdrawal realises its NBP value (an exchange: what came in) minus its FIFO cost.
6. **Bills (R6):** a bond with no coupon ever paid (or a 0 % coupon in its terms) is a bill: its discount in its currency (redeemed − purchases, commissions included), converted once. Bills and coupon bonds go through one redemption path: commissions (the purchases' and the redemption's) are deducted and tax withheld is credited alike; only the last coupon and the conversion differ (R5, R6).

Country per instrument: `InstrumentItem.country`, else the ISIN's prefix (`tax/country.ts`); set on the instrument page.
