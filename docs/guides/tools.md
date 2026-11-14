# Tools and equipment

Most projects need more than parts: a soldering iron, a multimeter, wire strippers, a hot-air station, safety glasses. The **Tools** section lists what your project needs, where you can get it, and what it costs.

![The tools section](../assets/screens/tools.webp)

## Where the list comes from

- **Your parts list.** Any line with the category *tool* (`bom/price-list.json`).
- **Your build plan.** Every tool named by a step in `build/plan.json`, with the steps that need it ("Needed for: Solder the LED; Check for shorts"). A tool named by several steps appears once.

A tool that the plan names but your list doesn't have is marked *named by your plan, not on your list yet*. **Add to my list** puts it on the parts list so you can price it and mark whether you own it. You can also add any tool by name.

## What you can do with each tool

| | |
|---|---|
| **I own this** | Counts it as 0 cost and sets it aside from the shopping list |
| **Price** | Type your own price. Yours always wins over anything found |
| **Find where to buy** | Searches the web for shops and product pages |
| **Remove** | Takes it off your list (a plan that still names it will still show it) |

The totals at the top show how many tools you need, how many you own, the cost of the **priced** tools you still need to buy, and how many are still **unpriced**. Unpriced tools are never guessed.

## Finding where to buy

**Find where to buy** uses a web search service ([Parallel](https://parallel.ai)). You bring your own key:

1. Get a key from Parallel.
2. Open **Settings → AI providers & keys**, find **Parallel web search**, paste the key, and use **Test**.

The server can also have a default key (`PARALLEL_API_KEY`). Without any key the button is off and the page says why; you can still enter prices by hand.

Each search returns up to five pages. For every page you see:

- the shop or site, with a link that opens in a new tab,
- an excerpt, and **when it was read**,
- a price **only if the page's text states exactly one**, shown with the words around it so you can check it,
- or *no single price* if the page lists several (a shop page with kits, tips and stands), in which case none is chosen for you.

{% hint style="warning" %}
A price read from a search excerpt is **not** a checked listing. It might be for a different model, a bundle, or an old page. Nothing is used until you press **Use this price**, and the total says where the number came from. Open the page and confirm before you buy.
{% endhint %}

Searching again replaces the earlier web results but keeps prices and links you entered yourself, and keeps your choice if it was one of those.

## Why it works this way

MEKNOVIA's rule is that it never invents a price. A web page is real evidence only of what it says. So the tool shows what the page says, with its link and the time, and leaves the decision to you.

## Related

- [Parts, prices and alternatives](parts.md): the same list, for components.
- [Build studio](build-studio.md): where steps name their tools.
- [Settings](settings.md): adding your search key.
