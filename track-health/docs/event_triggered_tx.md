# Event-triggered transmission (ESP32 firmware note)

**Status: design note, not implemented in firmware.** The numbers below come from `python estimate_tx.py --with-healthy-demo`, which replays `outputs/history.jsonl` (this run: `outputs/sim/history.jsonl` from `simulate_passes.py`, seed 7) and a quiet-track history built from the demo healthy runs. Both histories are **simulated** (`simulated=true`). Re-run the script on real recordings before quoting a saving.

## Idea

Today the ESP32 sends every reading (20 Hz) as one JSON packet of about 220 bytes. Most of the time the track is normal and the backend does nothing with that detail. Instead:

| Mode | When | What is sent |
|---|---|---|
| Summary | all readings in the last second were normal | one packet per second (1 Hz) with max `vib_rms_g`, max `vib_peak_g`, max `kurtosis`, max `abs(lateral_x)`, mean `temp_c`, max `load_t`, first/last `pos_m`, mean `speed_cms`, count `n` |
| Full rate | a reading looks abnormal | every raw packet, from `PRE_S` before the trigger (from a ring buffer) to `POST_S` after the last abnormal reading |

Summary packet example (about 260 bytes as JSON, standing in for about 20 raw packets):

```json
{"sensor_id":"N01","t0":1733240000.0,"t1":1733240000.95,"track_section":"S05","n":20,
 "vib_rms_max":0.231,"vib_peak_max":0.79,"kurtosis_max":3.4,"lateral_max":0.03,"temp_c":27.6,
 "load_max":0.0061,"pos0":0.61,"pos1":0.68,"speed_cms":38.0,"summary":true}
```

## What the ESP32 must decide on its own

The device cannot wait for the server, so it needs a local trigger that is **at least as sensitive** as the server rules. Otherwise a crack could hide inside a summary:

1. **Vibration**: the server sends the device each section's speed fit from `models/baseline.json` (`a`, `b`, `resid_std`, about 24 numbers for 8 sections). The device computes `z = (rms - (a + b*speed)) / std` and triggers at `z >= 1.5`, below the server's 2.0, to leave margin.
2. **Impulse**: trigger on `kurtosis > 4` or `peak/rms > 6` regardless of z (crack signature).
3. **Temperature**: `temp_c >= 33` (server suspicious is 35). **Load**: `load_t` above the level that gives 38 MPa (server: 40).
4. **Lateral**: `abs(lateral_x) > 0.08` g (server limit 0.10).
5. **Heartbeat**: send at least one summary per second even when nothing changes, so the server can tell "quiet" from "offline".
6. The summary carries **max** values, never means, for the vibration channels. So a single high reading in a summary window still reaches the server, which can ask for full rate (a downlink flag) if a summary looks wrong.

## Estimated saving

| History | Readings | Abnormal | Window −0 / +0 s | Window −0.25 / +0.5 s | Window −1 / +2 s |
|---|---|---|---|---|---|
| Simulation, 10 passes (crack + S03 heat + bumps) | 561 @ 20 Hz | 96 (17.1%) | **75.7%** saved (123,240 → 29,911 B) | 17.2% | 0.0% |
| Quiet track (demo healthy runs) | 311 @ 20 Hz | 8 (2.6%) | **90.6%** saved (68,357 → 6,434 B) | 54.4% | 23.8% |

How to read this:

- **The full-rate window matters more than anything else.** A simulated lap of the model track lasts only 2–5 s, so a ±1–2 s window around any abnormal reading covers the whole lap and nothing is saved. On a real line a pass over one section is much longer than the window, so the −1/+2 s column should improve a lot there. Measure it on real runs.
- **The trigger's false rate sets the floor.** Even on a healthy track, 2.6% of readings reach z ≥ 2 from noise alone. Each one opens a full-rate window. A lower device trigger (1.5) opens even more. The repeated-pass rule helps the alerts, but not the radio.
- **The upper limit** for a perfectly quiet track is about `1 - 260 / (20 × 220)` ≈ 94%.

## Cheaper still (not estimated here)

- Send packed binary instead of JSON. The 11 numeric fields fit in about 40 bytes (int16 scaled values), about 5× smaller than the 220-byte JSON, on top of the saving above.
- Drop the summary rate to 0.2 Hz while the cart is parked (`speed_cms` ≈ 0).

## Backend changes needed

- `POST /ingest` accepts summary packets (`"summary": true`). Treat them like a reading built from the max values, and skip the stuck-sensor check (a summary repeats by design).
- Pass detection already works on timestamps and sections, so it is unchanged.
