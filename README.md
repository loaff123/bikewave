# BikeWave

[Try the interactive planner / 在线体验](https://loaff123.github.io/bikewave/)

On a fictional 865 m bike route, the current signals give riders an 8-second departure window in the weaker direction. Moving three signals by +5, −3 and +5 seconds doubles that window. One more second of bandwidth takes two more seconds of retiming.

BikeWave finds the least total shift needed for each two-way departure width. It protects a continuous range of travel times on every leg, including combinations of fast and slow legs. Use it to compare fixed-time corridor designs and check a proposed offset plan before a detailed traffic study.

## Start with five signals

Run with Node 24, offline, with no packages to install.

```sh
node cli.mjs demo
node cli.mjs example.json --csv > timing.csv
```

The [input](example.json) reserves 14 seconds for shifts. The [result](evidence/demo.json) has `width = 16`, `cost = 13`, `starts = [17,14]` and `shifts = [0,5,-3,5,0]`. Start times refer to a shared cycle clock. Opposite ends need not start together. To run the web app locally, serve this folder with `python3 -m http.server 8000 --bind 127.0.0.1` and open [the local version](http://127.0.0.1:8000/).

1. Compare **Existing** and **Optimised**. For the latter, leave Grove in [17, 34) or Quay in [14, 30) seconds of the 80-second cycle. The shorter window sets the common width. Exact end times are excluded.
2. Increase the shift budget to 15 seconds. Both ends now have at least 17 seconds. Expand **Width → minimum shift** to see each threshold.
3. Try `0,0,0,0,0` under **Signal timing audit**. Inspect the green interval and arrival envelope at each signal. CSV follows the displayed plan. Input JSON and All costs save the corridor and the optimisation results separately. Save a manual preview as CSV before changing the budget or reloading.
4. Under **Edit data**, derive times at 19–21 km/h and calculate. At the original budget this gives 13 seconds. Try 15–25 km/h and no positive two-way band survives. The result covers every allowed speed combination. Individual trips can still get through.

## Model and files

All quantities are integers. Positive shifts delay both greens at a signal, negative shifts advance them. A cap of zero locks the signal. A separate budget counts the sum of absolute shifts.

| JSON field | Meaning and limits |
|---|---|
| cycle | Common cycle in seconds, 6–150 |
| budget | Total seconds of shift, 0–1800 |
| signals | 2–24 rows in outbound order. Each row is [ID, outbound start, length, return start, length, shift cap]. Starts range from 0 to cycle − 1, green lengths from 1 to cycle − 1 and caps from 0 to half a cycle rounded down. |
| legs | One row per adjacent pair, in outbound order for both directions. [metres, outbound min, outbound max, return min, return max]. Distance 1–5000 m, ordered travel times 1–900 s. |

Use unique IDs of up to 16 ASCII letters, digits, underscores or hyphens beginning with a letter. JSON requires integer literals and unique fields. The speed helper replaces both travel ranges with equal bounds in the draft, rounding each lower time down and upper time up. Check and adjust these assumptions for slopes or delays. Outside this helper the engine reads times directly. Distance is descriptive.

Run `node cli.mjs -` with JSON on standard input, or `node cli.mjs batch` with an array. Invalid inputs produce a nonzero exit. The JSON frontier includes every attainable whole-second width even above budget. Row zero is a fallback with no guaranteed common interval. The best row uses the largest affordable width. For each width the solver minimises cost, then chooses the earliest outbound and return phases in that order. The browser and CSV show the longest window per direction for the selected shifts, so their start times can differ from those of the common-width witness.

**Scope.** All sample traffic is synthetic. Results refer to arrival instants, without queues, stops, start-up delay, actuated cycles, clearance or interactions with other routes. Never use them as controller instructions or permission to enter an intersection. A wider window does not measure real delay savings. The plot spaces signals uniformly by index. For long trips a cycle can be smaller than one pixel. Use the table and CSV for exact values.

[Method, comparisons and reproduction](REPORT.md) · [MIT licence](LICENSE)

## 简体中文

BikeWave 用于研究双向骑行绿波。在 865 米的虚构示例中，五个路口原本只能保证双向各有 8 秒的连续出发窗口。将其中三个路口的双向绿灯分别平移 +5、−3 和 +5 秒，窗口增至 16 秒。工具还计算每种窗口宽度所需的最低调整成本。

运行 `node cli.mjs demo` 查看所有预算门槛，或用 `node cli.mjs example.json --csv > timing.csv` 导出逐路口核验表。需要 Node 24，无运行时依赖。网页支持简中，刷新前请导出数据。

1. 切换原时序和优化后方案。默认预算 14 秒，实际用掉 13 秒。去程可在周期第 17 秒起到第 34 秒前出发，返程为第 14 秒起到第 30 秒前。两端不需要同时出发。
2. 将预算增至 15 秒，双向均可获得至少 17 秒。也可输入逗号分隔的偏移逐路口核验。正数延后，负数提前，同一路口两个方向一起调整。CSV 对应当前预览，成本明细对应优化结果。
3. 编辑数据时可按路段长度和速度范围推算时长。默认预算下，19–21 公里/小时得到 13 秒窗口。扩大到 15–25 后无法保证所有组合都通过。个别骑行者仍可能一路绿灯。

输入采用整数秒。周期 6–150 秒，预算 0–1800 秒。路口按去程顺序填写编号、去程绿灯起点和时长、返程绿灯起点和时长、偏移限额。相邻路段按同一顺序填写米数和双向最短、最长行程时间。图上路口按序号等距排布，长距离以表格为准。

本工具用于固定周期的方案研究。未计排队、起步、感应控制、过街清空和周边线路影响。模拟窗口无法证明实际延误减少，不可直接用于控制信号或判断现场通行权。[技术报告与复现步骤](REPORT.md)
