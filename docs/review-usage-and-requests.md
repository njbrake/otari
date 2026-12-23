# Review usage and requests

**Activity**, the page the dashboard opens on, shows what a time window cost and
where the spend went. The per-request log is the **Requests** view of
**Traces**, beside its list of agent sessions (see [Sessions](sessions.md)).

## Activity

Pick the window at the top: **Today**, **Yesterday**, **7D**, **30D**, **3M** or
**6M**; Activity opens on **30D**. Days are your browser's calendar days. **Today**
runs from midnight to now and **Yesterday** is the whole day before it, both
read by the hour; the others are whole days ending with today. On a phone the
same windows are in a select. **Refresh**, beside the window, reads every
figure again, and the time beside it says when they were last read. **Share**
paints the figures and the usage chart (below) into a PNG to download or copy
to the clipboard; it is drawn in your browser and nothing is uploaded. What
Activity shows depends on your role.

An organization owner or admin sees the whole organization, or one workspace
picked beside the window when there is more than one.

**Needs attention** comes first, over the last 24 hours whatever the window.
Each line says what is wrong and ends with the link or dialog that fixes it:

- a spend limit that is reached, at 80% or more, or on pace to run out before it
  resets (**Raise the limit**);
- requests the gateway refused, and failures of the gateway or a provider
  (not the caller's own mistakes) at 2% or more of requests, five at least
  (**See the refusals**, **See the failures**). Each is named by workspace,
  and its link opens **Requests** on that workspace; failures spread across
  workspaces with none past the threshold on its own are one row for the
  organization, opening the workspace with the most;
- an API key in use that expires within 7 days (**Open in API keys**);
- for the deployment operator, a provider the gateway cannot reach
  (**Check the provider**).

With nothing to act on it says so in one line. The figures follow:

- What the window cost, against the same span before it (**Today** against
  yesterday up to the same time of day), with spend per hour or per day. When
  part of it never counted toward a budget (an API key marked exempt from
  budget, or imported usage), the line under it splits it
  (**$30.00 charged · +$20.00 not charged**); otherwise a window longer than
  today says what was spent today.
- How much of the organization's spend limit is used, and what the period is on
  pace to cost. With no limit set, **Set a team budget** sets one.
- **Failures** over the window: the share of requests that failed, judged by
  the thresholds **Needs attention** uses: **Healthy**, **Elevated** (2% or
  more, and at least five failures) or **High** (10% or more, over at least
  20 requests). It counts every failed request, the caller's own mistakes
  included. **N failed** and **N unpriced** open those requests in **Requests**
  when Home shows one workspace, since **Requests** lists one at a time.
- Billed tokens, and how much of the input was read from cache.
- **People active**: how many members spent anything in the window, and how
  many sessions ran. **See the sessions** opens them, on the workspace Activity
  shows or on all of them.

Owners and admins can [set or change a spending limit](set-a-budget-and-ceiling.md)
from the account menu, then **Settings**, then **Organization** → **Spend &
budgets**. If the organization has
a USD limit across all providers, expand the sidebar and select **Team budget**
to open the same page. Provider-specific limits alone don't show this shortcut.

**Month against the budget** reads one calendar month at a time: its charged
spend (what counted toward a budget) as a running total, a bar a day, against
the team's monthly budget, or the picked workspace's. Months are UTC, as budgets
reset on the 1st in UTC. While the month runs, the days still to come are
hatched at the month's pace so far (once it has run a day and a tenth of the
month), **Today** marks where the month stands, and **Over budget** marks the
day the total crosses the budget, with a ~ where that day is projected. The
picker reaches back eleven months; an earlier month is drawn against the budget
as it stands today. A budget that resets on another cadence draws no line, and
the band names it instead. A budget set partway through the month counts from
that day, as the gateway does: its line starts there, the spend before it is
grey and counts toward nothing, and the figure under the title is what the
budget has counted, the same figure as the sidebar. Point at a day, or focus the chart and use the arrow keys, to
read it.

**Where it went** then breaks the window's spend down by **People**,
**API keys**, **Models**, **Providers**, **Tasks** (what each Git branch cost,
see [See what each branch cost](receipts.md)), **Sessions** (the session label agent
traffic carries; offered where the deployment records sessions), **Channels**
(**API**, **Imported** or **Playground**), **Routing policies** (**Direct** for
the requests that named a model), **Workspaces** (offered when there is more
than one workspace) or **Tools**. Each row shows what it spent, and once any of
the window's spend was not charged, **Charged** and **Not charged** apart; then
its **Requests**, **Tokens**, **Failed** requests and **p95 latency**, and its
share of the total. People, keys, providers and workspaces also show their top
model, and people, keys and workspaces the spend limit they work under, with a
meter and when the limit resets. A key's row also says when it was last used,
and warns when it expires within 7 days. Where the table has less room than
its columns take, it gives some up rather than scroll sideways, in this order:
**Not charged**, the top model, the share (then shown beside the spend),
**Tokens**, **Charged** (what was not charged then shows under the spend),
**p95 latency**, **Failed** and **Requests**. The column it is sorted by stays.

Press a column's header to sort by it, and again to turn it around; on a phone,
or for a column the table gave up, pick the order from **Sort by**. The sort is kept in the URL and decides which
rows the server lists, so sorting by **Failed** shows the rows with the most
failures even when they spent little. The p95 latency is read from the requests
themselves and can arrive a moment after the rest. The five first rows show,
and **Show all** lists the rest. A person's name opens their page (see
[One person's spend](#one-persons-spend)). At the end of each row,
**Sessions** opens its sessions over the same window, **Requests** its requests
(providers, sessions, channels and policies), and **People** narrows the table
to that workspace's people. A row's menu sets or changes its spend limit, opens
its requests, opens the requests without it (people, keys, models and
policies), and for a key opens it in **API keys**.

**Tools** lists each tool Otari ran itself (web search, web fetch, code
execution): its calls, failed calls and failure rate, what a call was billed on
average and the total cost. Each row opens the requests that ran it. A
deployment operator can set code execution's price per call from its row, and
reach the Web search page, where each search and fetch tool is priced, from the
others.

Above the table (except for **Tools**), a chart stacks each hour or day of the window from the
breakdown's four largest rows by spend and **Other** for the rest. It shows
**Cost**, **Tokens** or **Requests**; when part of the window was not charged,
**Include not charged** leaves that spend in or takes it out. Drag across the
bars, or click one, to narrow the window to that span: every figure and table
on the page follows, and the span shows beside the window picker until you
clear it or pick a window. The chart's days and hours are UTC.

**Recent failures** lists the window's latest failed requests: when, the
model, the key and the error. Each one opens that request in **Requests**, and
**See all** opens every failure of the window, again when Home shows one
workspace.

**Providers** names the provider each request went to, or the instance an
operator named, which is the figure to match against each provider's own bill
when your organization brings its own provider keys. Requests that recorded no
provider, such as imported usage that did not name one or requests refused
before a provider was picked, share one **Unknown provider** row, so the rows
still add up to the total.

Anyone else sees only their own requests in the selected workspace: what they
spent (split into charged and not charged as above), their tokens and their
sessions, and the spend limit on them there with how much of it is left. Where
several limits are on them, it is the one closest to its cap. Their **Needs
attention** lists their own refused and failed requests of the last 24 hours
and their own keys that expire within the week, and **Recent failures** lists
their own failed requests.
**Where it went** breaks their spend down by **API keys**, **Models**,
**Providers**, **Tasks** (each of their Git branches), **Sessions**, **Channels**, **Routing policies** or **Tools**,
with the same columns, sorting and chart, and each row ends with **Sessions**,
or **Requests** where Sessions cannot filter on it, which opens what it ran. **Month against the
budget** reads their own charged spend, against the workspace's limit for each
person when that resets monthly.
Someone with no active key and no session yet is offered
**Create API key**; someone who may not create keys is told whom to ask.

### Get started

On a gateway with nothing to route to and nothing served yet, Activity opens with
**Get started with Otari**. The operator is offered **Add your first provider**,
an organization owner or admin **Add a provider key**, and anyone else is told
to ask an owner or admin.

## One person's spend

Open **People** and pick a person, or press a person's name in Home's
**Where it went**, to see where their spend went. Pick the
window above the figures: **This month**, the page's default, or **Today**,
**7D**, **30D**, **3M** or **6M**, as on Home. The figures, the breakdown and
their sessions all follow it, and the window is kept in the URL.

**Charged** is what counts toward their budgets. Spend through an API key marked
exempt from budget, such as a key that records a Claude Code subscription's
usage, and imported usage are tracked but not charged; when there is any, the
figure's line says how much (**+$40.00 not charged**). The two add up to the
**Spent** figure Home shows for them, which counts both.

**Where it went** breaks their spend down by **Models**, **API keys**,
**Providers**, **Sources**, **Sessions**, **Channels** or **Routing policies**,
the costliest first. Each row shows its spend, and once any of the window's
spend was not charged, **Charged** and **Not charged** apart; then its requests,
tokens, failed requests and p95 latency. Each column sorts the table, as on
Home, and **Show all** lists past the first five. A key exempt from budget is
marked **Exempt from budget**. Each row ends with **Sessions** (models and keys)
or **Requests** (the others), which opens what they ran on it over the same
window.

## Requests

Open **Traces** and pick **Requests** for the per-request log. The two views
share one time range and the model, user, API key and status filters, which
stay in place when you switch views and are kept in the URL.

Both views open on one row of controls above the chart: the view's search box,
the **Time range**, **Views**, on Requests **Group by**, **Columns** (on a phone,
**Filters**), and at the right edge the view's refresh and, on Requests, its
live controls. The filters you
apply show as chips in a row directly under it.

Filter from a column's header: each filterable column has a funnel that opens
its values with how many requests carry each, busiest first, with a search box
when the list is long. Check a value to keep only its rows, or press the slash
beside it to leave it out. On Requests, **Model** also lists providers and,
once the window ran one, the gateway tool a request used, and offers
**Hosted only** or **Own keys only** for who paid the provider; **API key** lists
the sources requests came from once there is more than one, the channel a
request came in by (**API**, **Imported** or **Playground**) and **No API key**
or **No session**; **User** offers **No user**; **Routing** lists routing
policies and offers **Direct requests only**; the token, **Cost** and **Total
time** columns show only the rows above a threshold; **Cost** offers **Priced
only** or **Unpriced only**; and **Status** takes several statuses at once. The
funnel takes the accent color while its column is filtered. Every filter,
including one a link set (a session, a status code, an endpoint), is a chip in
the row under the controls that removes it; **Clear all** removes them
together.

You can also filter from a cell: point at a user, model, routing policy, API
key or status and press the funnel beside it for **Only** that value or
**Exclude** it. From the keyboard, move to the cell with the arrow keys and
press Shift+F10 or the context-menu key; the funnels take no Tab stop of their
own. An empty cell offers only its own
rows. Pressing a request's tool marker in **Model** keeps the requests that ran
those tools. These write the same filters as the column's funnel, so they show
in it and in the chip row.

Each request is listed once, as the row that settled it. When a routing policy
recovered from a failed attempt, **Show recovered attempts** in the **Status**
column lists those attempts indented under their request.

Press a column's header to sort the whole window by it. Names run A to Z
first; tokens, **Cost** and **Total time** run largest first, and **Status**
puts failures first. Press it again for the reverse order and a third time to
go back to newest first. **API key** sorts by the key's name, or the source of
a request no key made. The order is kept in the URL. Under **All**, a sort
other than time, like a search for anything but an ID, reads the last year,
the span the chart shows.

### Group requests

**Group by** on Requests collapses the log to one row per API key, session,
model or person (**By person** is not offered under **My requests**). Each
row names the group and its most-used models, and adds up its requests: how
many, how many failed, the cost, the tokens, the average total time, and when
the first and the last of them arrived. Groups are listed with the most
recently active first, 50 at a time; **Show more groups** lists the next ones.
The figures cover the window the totals line does, so under **All** they add up
the last year.

Press a group, or focus it and press Enter or Space, to open it to its eight
newest requests, which open in the request panel as any row does. A group with
more than eight offers **Show all**, which filters the log to that group's
value (the same filter its column's funnel writes, or **No API key**, **No
session** or **No user** for the group with none) and turns the grouping off.

A group follows time, so it does not apply while the log is sorted by another
column: **Group by** then reads, for example, **By model, paused by sort**, and
the log is listed flat in that order. Picking a grouping returns the log to
newest first and groups it. The grouping is kept in the URL and in a saved
view. Phones list requests flat.

The search box on Requests finds requests by request ID (pasted whole),
or by part of a user's name or ID, a model (the one that served or the
name the caller sent), an API key's name, a source or a session. It searches as
you stop typing, and every view of the page (the chart, the count and the
column filters' values) follows it.

On a phone the search box takes the full width and the controls follow it.
Requests are listed as rows of three lines: the model and its cost; who sent it,
with its tokens and total time; and how long ago, with its outcome when it did
not simply succeed. A colored square at the start of the row is the outcome.
The list starts with the 20 newest and **Load 20 more** adds the next ones to
the end, up to 1,000; live updates pause once more than the first 20 are
listed, as they do on a later page, and resuming goes back to the first 20. The totals line stays pinned over the list as it scrolls.
Pressing a row opens the request over the whole screen.

The chart on a phone picks one bar rather than a range: press it and slide
across the bars, and the line above the chart reads out the bar under your
finger; lift to filter the log to that bar.

Since the list has no headers, the row of controls has a **Filters** button
instead, with a count of the filters applied. It opens a sheet with a **Sort**
section that orders the list, a **Cost** section that keeps only the requests
above $0.01, $0.10 or $0.40 in one row of choices and offers **Priced only** or
**Unpriced only**, and one section per other filterable column, in the table's
order, each holding what that column's funnel holds. Expand a section to load
its values; changes apply as you make them. **Done** closes the sheet and
**Clear all** removes every filter.

Above the table, one line adds up the requests the filters leave, over every
page: how many, how many failed and how many attempts a routing policy
recovered from, what was billed, what imported subscription usage would have
cost (which nothing charged through the gateway), how many requests have no
price (press it to list them), the tokens with their cache share, and the 95th
percentile of total time. Under **All** it adds up the last year, the span the
chart shows, so with older requests the line counts fewer than the pages hold.

The log is live by default: on the first page, with no request open and a
window that runs to now, the newest rows and the count catch up every ten
seconds, and the totals and the chart every minute. It pauses by itself on a
later page, while a request is open, while the log is sorted by a column, and
on a window that has ended, so nothing
moves while you read. **Live** beside the refresh control pauses and resumes
it; while paused it says why, and pressing it goes back to the newest requests,
newest first.
While paused, a **new · load** button says how many requests have landed since,
except under a column sort, where new requests do not land at the top.

On a desktop, drag the edge of a column's header to resize it, and use
**Columns** in the row of controls to hide or show columns; the column
that names each row (**Model** on Requests, **Name** on Sessions) is always
shown. A filter on a hidden column stays in the chip row and still applies.
**Reset columns** returns the widths and the columns to the defaults. The
layout is saved to your account, per view, so it follows you to another browser
or device.

**Status** narrows Requests, and Sessions for errors and successes. Exclusions,
**Provider**, tool, source, pricing, routing and thresholds narrow Requests only, so they stay behind
when you switch to Sessions. On Requests, dragging across the chart narrows the
range.

Both views and their filters follow your role in each workspace. As a member or
viewer, you see only your own requests and sessions. As a workspace owner or
admin, you see everyone's in that workspace. Organization owners and admins see
them across the organization. For example, if you manage Engineering and belong
to Design as a member, **All workspaces** shows everyone's requests in
Engineering and only yours in Design.

**People** lists the workspace roster. The same rules apply to spend, tokens,
models, sessions and refusals. **Private** means you cannot see that person's
usage in the selected workspace.

### Saved views

**Views** keeps a page's filters, search, time range, sort and, on Requests,
grouping under a name, in
the selected workspace. It lists the page's built-in views first (on Requests
**All requests**, **My requests**, **Failures this week**, **Expensive calls**,
**Subscription usage** for imported subscription traffic and **Billed API
traffic**; on Sessions **All sessions**, **My sessions**, **Sessions with
errors**, **Costliest this week** and **Longest running**), then yours, then
those shared in the workspace with who shared them. Pick one to apply it: it
replaces the filters rather than adding to them, and goes back to the first
page. The button names the view the page shows, with a dot once you change a
filter, and **Save changes to** puts the change on a view of your own.

**Save current view** names the page as it stands. Someone who manages the
workspace can also share it with the workspace, and only they can change a
shared view or delete one somebody else shared. A view's menu renames it,
saves the current filters over it, shares or stops sharing it, and deletes it.
**Copy link** copies the page's address, which opens on the same filters and
names the same view in the workspace the reader has selected; a reload keeps
the view's name too. You keep up to 50 views per page in a
workspace. A dragged span on the chart is not part of a view. Your private
views in a workspace are removed when you leave it, lose access to it or delete
your account; your shared ones stay shared. A shared view whose owner has left
lists them by name, or as **Former member** once their account is deleted, and
anyone who manages the workspace can rename it, save the current filters over it
or delete it. It cannot be made private again, since nobody would be left to
open it, so its menu offers **Delete** where an owner's offers **Stop sharing**.
Should its owner return to the workspace, it is theirs again. On a
phone, **Views** sits in the same row of controls as **Filters**.

The views follow the workspace selected in the dashboard. A link from Activity opens
them on the workspace Activity showed instead, or on all workspaces, and a
**Workspace** control beside the title says which and changes it. Picking a
workspace in the dashboard's switcher goes back to following it.

## Investigate a fallback or error

Open **Traces**, select a session, and look under **Where the gateway stepped in**. One request can include several attempts. A recovered failure means another provider attempt answered and Otari recorded the request as complete. A provider can answer before the Gateway fails. If the Gateway result is missing or your client did not receive a response, check the client and Gateway logs before retrying.

Select a request to compare the first choice with the provider that answered. A grouped price can show both the cost per request and the total. If any requests are unpriced, the known costs cover only part of the group.

Use **Copy for your agent** to copy the error and suggested next step. Review the text before sharing it. It can include the provider’s message and a link to the trace.

## Find one request

To find one request, open `/requests?request=<id>` with the `Otari-Request-ID`
its response carried. Routed requests share a request group, so the log shows
each model tried and the one that served the response. Imported usage is labeled
by its source and does not use a budget (see
[Import usage from outside Otari](external-usage.md)).

Pressing a row opens it in a panel beside the log (on a phone, over the whole
screen). Its header carries the
request ID with a copy control and where the request sits in the page (`3 /
25`); **K** and **J** step to the previous and next request. The panel shows:

- for a failed request, a banner naming the status in words and the stored
  error; a request the gateway refused under `require_pricing` says so, and an
  operator can price the model from it;
- for a routed request, every attempt in order, how many failed or were skipped
  before the one that served, and each failed attempt's error;
- **Requested as**, the name the caller sent and whether it was a model, an
  alias (with its target) or a routing policy, beside **Served by**, the
  `instance:model` that answered (**Target** on a request nothing served).
  Requests logged before Otari recorded the name, and batch results, show only
  the second;
- **Channel**: an API key, no key (the Playground or the master key), or an
  imported source's subscription, with a chip when the request does not count
  toward budgets;
- each gateway tool the request ran, with its calls, failures, rate and cost;
- the token mix as a bar with its cache-hit share, the cost (billed, or the
  equivalent cost of imported usage) split into model and tools, and whether it
  counts toward budgets;
- the time to the first streamed token, the total time and the provider's own
  compute time where it reports one.

The buttons along the bottom filter the log to the request's session, model or
gateway tool, and on a chat request **Open in Playground** opens the model
that served it.

## Ask your agent instead

The same spend, requests and traces are readable from Claude Code, pi or any
other MCP client, so you can ask "what did we spend on each model last week?"
or "why did this request fail?" without leaving your editor. Connect it with an
access token: see [Read Otari from your agent](read-otari-from-your-agent.md).
