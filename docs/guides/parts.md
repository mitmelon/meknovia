# Parts, prices and alternatives

The parts list is `bom/price-list.json`. It opens as a table.

![The parts list](../assets/screens/34-file-price-list.webp)

## The table

| Column | Meaning |
|---|---|
| **Part** | Name, plus the search words used to find it. |
| **Qty** | How many you need. |
| **Supplier** | The offers found for it, and which one is chosen. Shows a link to buy and the stock at the time. |
| **Unit** | The price used. Type your own to override anything else. |
| **Line** | Unit price × quantity. |
| **Source** | Where the price came from. |
| **Owned** | Tick if you already have it: it costs 0. |

A line can be a **component**, a **tool** or a **material**. Parts prices come from Mouser; tools are handled in [Tools and equipment](tools.md), which searches the wider web.

Totals at the top add up what is priced. Lines with no price are counted separately and never guessed. Shipping and tax are not included.

## Where prices come from

| Source | Meaning |
|---|---|
| **supplier listing** | A real in-stock listing from a supplier, with link and time read |
| **you entered** | A price you typed, or a manual offer with your supplier's link |
| **owned** | You have it already |
| **no price** | Not priced |

Your own price always wins over an offer.

## Find the cheapest parts

**Find cheapest parts** searches Mouser for every unowned, unpriced component line and chooses the cheapest listing that has **enough stock for your quantity**, at the price break that quantity qualifies for. Each offer keeps its supplier, SKU, manufacturer part number, link, stock and the time it was read. It takes a couple of seconds per part because Mouser limits how fast it can be asked.

This needs a **Mouser API key**, set on the server (`MOUSER_API_KEY`) or in **Settings → AI providers & keys**. Without one the button explains that no supplier is configured, and you can still enter prices and links by hand with the link icon on each row.

{% hint style="info" %}
Mouser is the only supplier with checked listings. If Mouser fails or there is no Mouser key, and web search (Parallel) is configured, the button searches shop pages on the web instead. Those offers are marked as search results: a price is shown only when the page excerpt states one clearly, and nothing is chosen for you. Open the link and check the price and stock before you pick one. Don't assume any of these is the cheapest place to buy.

A price in another currency (say a UK shop's £ price on a USD list) is **not added to the total**. MEKNOVIA doesn't convert currencies, so the editor names those lines under the totals. Enter your own price in the list's currency to include them.
{% endhint %}

## Alternative parts

On any line, the **Find alternative parts** button searches the same supplier for other in-stock listings, using the line's search words (you can change them). Each result shows manufacturer, part number, price, stock, and how much cheaper or dearer it is than the current choice.

**Use this** swaps the line to that listing. The server looks the listing up again when you click, so a price can't be forged from the browser. After a swap:

- Your old hand-entered price for that line is cleared (it belonged to the old part).
- The old offers stay in the list.
- If an AI provider is configured, the build plan is re-planned around the new part. If not, you're told the plan wasn't updated.

{% hint style="warning" %}
**A swap does not change your circuit, 3D model or firmware.** Matching search words doesn't mean matching electrical behaviour. Check the datasheet for voltage, pinout, package and logic levels before you order, and update the circuit yourself.
{% endhint %}

## Buildability score

The **Overview** shows a score out of 100 for how close the project is to being buildable, and what's holding it back.

| Factor | Weight | Full marks when |
|---|---|---|
| Parts | 35 | every part you need to buy has a price, and the chosen supplier has enough stock |
| Circuit | 20 | a circuit exists and has no problems |
| Firmware | 25 | firmware compiled, and the sources haven't changed since |
| Build plan | 20 | a plan exists and nothing is blocked |

Firmware only counts if the project has firmware a toolchain can build. The score says nothing about whether the design is **correct**. Only tests on real hardware show that.

## The Components page

**Components** in the left rail, outside any project, has three tools:

- **Find a part** searches Mouser live with your key. It shows each part's stock, its price for one piece, and links to the listing and the datasheet. "Out of stock" and "unknown stock" are shown differently. Without a key, the page says no supplier is set up; it never shows estimated prices.
- **Check a chip** says whether MEKNOVIA can upload to that chip from the browser and whether a built-in emulator can run it. Chip profiles from your plugins are shown too.
- **Circuit builder parts** lists every part you can add to a circuit, with its pins, including parts from plugins.

The "library" of published projects is **Discover**.
