# Camera equipment and synchronized video evidence — HR38

23 December 2026 · Research and prioritized future design, requested by owner. Extends [Vision and Jetson concept](../vision-and-jetson-concept.md) and [OT sensor research](ot-sensor-instrumentation.md). Record-first solution for 2027 sailing data collection; detection and operational use are separate future decisions. No procurement, software implementation, operational deployment or change to [safety boundaries](../../SAFETY.md) is authorized.

## 1. Purpose and recommended approach

The near-term deliverable is useful local forward video, synchronized to actual vessel/environment data, not a collision-warning product. Capture sailing footage while the owner has access to the yacht in 2027; use it for shore/laptop replay, training and comparison of later detectors without requiring Jetson acquisition first. Also useful for reviewing sail handling, sea state, visual conditions and watchkeeping events. Keep human lookout and existing radar/AIS independent. No video, camera or automatic detection is installed or verified by this design.

Start with one fixed-mounted, configurable 4–8 MP outdoor PoE camera on an isolated local camera LAN, a low-rate viewing stream, original main-stream compressed recording to external SSD and timestamped shared context. Existing Pi 4 can be evaluated for stream copying and relay; if resource isolation is inadequate, use an optional separate recording appliance. Do not transcode 4K on the core by default. Later optional switched Jetson inference is independent of capture and alarm service. A camera may be selected initially for temporary recording, not necessarily final marine installation.

## 2. Camera shortlist and options

Manufacturer specs reviewed 23 December 2026; exact regional revisions, lifecycle, firmware, availability and installed prices need confirmation. Do not equate marketing lux, DORI, IR range or person-detection distances with small buoy detection at sea. Outdoor IP rating is not saltwater/vibration qualification.

| Candidate | Relevant published characteristics | Recommendation / limitations |
| --- | --- | --- |
| [Dahua IPC-HFW5442E-ZE S3](https://www.dahuasecurity.com/bd/products/network-products/network-cameras/WizMind-5-Series/S-Series/4MP/IPC-HFW5442E-ZE%3DS3) | 4 MP 2688×1520, 1/1.8-inch CMOS, motorized 2.7–12 mm lens, 115–47° horizontal field, adjustable shutter, H.264/H.265, PoE/12 V, IP67 | Strong budget-class reference for day/twilight comparison; some regional pages mark this family discontinued, so obtain supported current equivalent and firmware before purchase. Large bullet housing adds windage. No active IR/visible illumination underway by default. [Finnish supplier example](https://ameproduct.fi/tuote/kameravalvonta/ip-tuotteet/putkikamerat/dahua-ipc-hfw5442e-ze-s3/). |
| [Dahua IPC-HFW5849T1-ASE-LED S2](https://www.dahuasecurity.com/products/network-products/network-cameras/WizMind-Series/5-Series/Full-color/IPC-HFW5849T1-ASE-LED%3DS2) | 8 MP 3840×2160, large 1/1.2-inch CMOS, fixed lens variants, IP67, warm illuminator | Useful class of affordable large-sensor 4K camera; EOL in some markets, verify supported replacement, field of view, passive low-light and ability to disable LEDs. |
| [Axis P1488-LE](https://www.axis.com/products/axis-p1488-le) | 8 MP 3840×2160, 1/1.2-inch CMOS, motorized varifocal ~114–46° HFOV, PoE class 3, IP66/67/NEMA 4X | Premium adjustable 4K reference; check price, physical size, power, salt corrosion suitability, configuration of WDR/EIS and local stream. [P1487-LE](https://www.axis.com/products/axis-p1487-le) 5 MP 1/2.8-inch 106–35° alternative, different low-light tradeoff. |
| [Raymarine CAM300](https://www.raymarine.com/en-gb/our-products/marine-cameras/visible-cameras/cam300) | Marine IP66, 3 MP max according to [manual](https://docs.raymarine.com/81411/en-US/latest/ProductOverview-7C6FBFAB.html), wide lens, ONVIF Profile S, PoE/12 V | Good deck/approach/close-range view, low power, but ultra-wide optics and lower effective resolution limit distant small objects. Published FOV descriptions differ; verify actual optical HFOV and crop. Do not connect private LAN to Axiom/Quantum. [CAM220IP](https://www.raymarine.com/en-us/our-products/marine-cameras/visible-cameras/cam220ip) narrower 1080p marine alternative, confirm availability. |
| [SIONYX Nightwave Digital](https://www.sionyx.com/products/nightwave-digital) | Passive enhanced low-light 1280×1024, 44° HFOV, H.264 network stream, nominal 5 W; [ONVIF/RTSP integration guidance](https://support.sionyx.com/support/solutions/articles/61000319151-configuring-nightwave-digital-as-a-video-source-within-a-simrad-mfd) | Strong later night research candidate, not required for daylight recording. Requires ambient photons; no promise of unlit debris detection. Vendor range refers to specified targets, not our use case. |
| [FLIR M232](https://marine.flir.com/en-us/marine-cameras/fixed-mount/flir-m232) | 320×240 thermal, IP H.264 video, pan/tilt | Useful thermal comparison for persons, vessels and objects with temperature contrast; cold floats may have little contrast, coarse resolution; high cost. No integration with steering/control. Fixed pose or logged PTZ angle needed for calibrated experiments. |
| [Raspberry Pi Camera Module 3 / Global Shutter](https://www.raspberrypi.com/documentation/accessories/camera.html) / [Arducam IMX462](https://docs.arducam.com/Raspberry-Pi-Camera/Pivariety-Camera/IMX462/) | Camera Module 3 12 MP sensor; Global Shutter 1.6 MP; IMX462 2 MP large-pixel low-light module | Low-cost bench research, custom housing, CSI/USB/driver and compression pipeline required. Not a ready marine IP camera; avoid long unsupported ribbon cables. Dedicated camera node only if justified. Action camera or existing phone can supply early labelled clips, not a substitute for synchronized long-duration capture. |

For affordable low light, prioritize actual sensor area, pixel size, aperture, optical transmission, configurable exposure and low noise over a STARVIS/STARVIS 2 label. Confirm actual sensor part and generation rather than infer from resolution. Sony IMX462 (STARVIS) or IMX585-class (STARVIS 2) reference modules are optional research; no exact IMX585 marine-rated network product qualified here. A 4 MP large sensor can outperform a small 8 MP camera at short night exposures. Compare the same objects under same exposure and light; disable dynamic crops, smoothing that erases small objects, overlays and proprietary smart codec if they degrade evidence. Fixed lens or locked varifocal preferred to PTZ as first research camera. Disable microphone, recognition analytics, P2P/cloud and remote access.

## 3. Optics, range and mounting

Initial candidate: one camera at adjustable 60–80° horizontal FOV; compare 60 and 90 degrees on trial footage. Later second wide 100–120° deck camera for coverage or narrower 30–45° fixed forward view for detail. Digital zoom cannot recover unrecorded pixels. Wide and narrow views complement but do not give reliable stereo ranging without known overlapping geometry and synchronization.

Corrected ideal pinhole calculation for an object of width w at range R near optical centre: pixel width ≈ (image width / (2 tan(HFOV/2))) × w/R. For a 0.30 m float at 100 m:

| HFOV | 2688 pixels (4 MP) | 3840 pixels (8 MP) |
| --- | ---: | ---: |
| 45° | 9.7 px | 13.9 px |
| 60° | 7.0 px | 10.0 px |
| 90° | 4.0 px | 5.8 px |

At 50 m double these values; at 200 m halve them. These are geometric upper-level illustrations, not detection probabilities/ranges. A few pixels can vanish in compression, blur, wave occlusion and glare; no universal reliable 8–10 px threshold. At 6 kn, 50/100 m to a stationary object directly ahead is ~16/32 s at constant speed; this is not available decision time or a safe clearance. Never claim a guaranteed warning distance.

Candidate placements: temporary forward deck/pulpit for accessible trial, then surveyed spreader height for visibility and serviceability if mechanically sound. Masthead increases motion and cable/service burden. Assess field obstruction by genoa, drifter, rig, spray, anchor and deck operations at different headings/heel; maintain navigation lights and lookout. Record mount height, relative position/orientation, lens settings, calibration, distortion, stabilization mode and revision. Mechanical review for wind loads, corrosion, strain relief, water ingress and safe mast work; no drilling or permanent mounting before survey. IP67 alone does not establish marine salt-spray suitability. A replaceable optical window or accessible cleaning is important.

Test shutter e.g. 1/250–1/500 s daylight, balanced against signal/noise and motion; record actual exposure. Night exposure tradeoff is critical: slow shutter produces blur on a pitching yacht. Low-light uses passive ambient light; active visible/IR illumination may reflect from spray, deck and rig, affect night vision and navigation; off by default. Thermal is supplemental only. No unvalidated night advisories.

## 4. Local video and storage architecture

```mermaid
flowchart TD
  C[PoE camera main and viewing streams] --> L[Private camera LAN / PoE injector]
  L --> F[Optional relay go2rtc / low-rate browser view]
  L --> R[Independent bounded FFmpeg stream-copy recorder]
  R --> S[External SSD segmented video + manifest]
  K[Signal K recorder and shared sail/forecast context] --> M[Timestamp / session / calibration alignment]
  I[Dedicated IMU and camera mount reference] --> M
  M --> S
  S --> P[Windows offline replay / labelling / training]
  L --> J[Later optional switched Jetson inference]
  J --> D[Advisory proposal / shared attention manager]
  K --> A[Independent alarm path]
```

Arrows are data flows only; camera capture and inference never required by navigation or alarms. Camera LAN does not connect to Quantum Wi-Fi or Axiom Ethernet; no new marine-network command interface. Use separate switched fused regulated 12 V camera/PoE branch, actual IEEE 802.3af/at class matched to camera, marine-rated cable and connectors, qualified electrical installation. No passive-PoE assumptions. Keep core power separate from optional camera/Jetson. Evaluate Pi/SSD USB power budget and start-up surges. Run camera off when unwanted; distinguish disabled, recording, view-only, degraded and fault. Local credentials, isolated network, no internet-required login, no camera remote WAN exposure.

Options:
- A (preferred experiment): IP camera hardware encodes, Pi recorder copies main stream without decode/transcode to USB3 SSD; low-resolution substream via relay to app. No Jetson. Pi4 throughput and interference must be measured, not assumed.
- B: camera microSD edge recording as backup or minimal standalone capture. Verify timestamps, recording limits, endurance, export and recovery; difficult to synchronize reliably if only vendor clips. Do not depend on proprietary cloud or NVR.
- C: separate low-power recording node/NVR if Pi resources or fault isolation inadequate. Require standard export and original timestamp evidence; avoid unnecessary NVR subscriptions, separate UI or proprietary analytics.
- D: Jetson after measured detection need, ingest same main stream; maintain recording independent of detector, LLM and GPU.

Use [FFmpeg segment muxer](https://www.ffmpeg.org/ffmpeg-formats.html#segment_002c-stream_005fsegment_002c-ssegment) with stream copy (H.264 first for broad replay compatibility, H.265 optional after compatibility check), keyframe/GOP interval ~1–2 s and 1–5 min segments (initial target 2 min). Actual segment boundaries follow keyframes. Use crash-tolerant container such as MKV or MPEG-TS, validate playable finalized files and actual timestamps; do not imply zero data loss. Write manifest atomically on closure, mark interrupted segments and reconnect gaps; preserve original media PTS and mapping to capture time, not just file modification time. Optional [go2rtc](https://github.com/AlexxIT/go2rtc) relay for local viewing; RTSP/ONVIF discovery/control support varies. Separate main stream for evidence and lower bitrate substream for glance view; browser viewing transport may require relay, not direct RTSP. No burn-in AI boxes in raw evidence. Use local fixture or recorded video bench tests in existing Windows app, no preview environment.

### Storage calculations and retention

Decimal GB = average bitrate in Mb/s × 0.45 × hours, excluding overhead. Actual VBR in moving sea scenes may differ; measure sustained and peak bitrate.

| Main stream bitrate | GB/hour | 10h sailing day | 20 such days |
| --- | ---: | ---: | ---: |
| 4 Mb/s | 1.8 | 18 GB | 360 GB |
| 8 Mb/s | 3.6 | 36 GB | 720 GB |
| 12 Mb/s | 5.4 | 54 GB | 1,080 GB |
| 16 Mb/s | 7.2 | 72 GB | 1,440 GB |

Start with 1 TB external SSD (or 2 TB if longer archival passages desired), dedicated volume/partition separate from core/recorder database. Illustrative usable recording budget 800 GB from 1 TB after reserving 20% for free space/overhead; at 8 Mb/s ~222 hours or 22 ten-hour days, before pinned clips and other overhead. Continuous 24h capture at 8 Mb/s ~86.4 GB/day. Two identical streams double storage. No promise to retain whole season locally. Use bounded rolling quota, minimum free space, oldest unpinned prune, explicit health/free space/bitrate and storage pressure notices. Pinned clips have their own bounded allowance and user export/delete; if pinned data fills quota stop capture with explicit status rather than prune protected evidence or affect core. Core recorder/alarm disk never filled by video. Export selected passages to encrypted offline SSD/home archive with checksum manifest; not to GitHub or automatic cloud. Manual mark captures e.g. previous 60s and next 120s via segment index; retain representative non-event/background clips, not just successful detections. No generic security motion-trigger-only mode (sea constantly moves). Default manual passage session or owner-approved recording window, not unattended continuous surveillance.

### Power planning (illustrative, not measured)

Camera 5–10 W + PoE conversion loss + incremental SSD/recording load 3–6 W implies budget roughly 10–18 W incremental, or ~8–15 Ah for 10h at nominal 12 V. Existing Pi/router draw excluded; check actual model peak PoE draw and startup. Later switched Jetson adds its measured workload, not required for capture. Thermal and night cameras have different consumption. Protect core/alarm operation under low battery; manual shutdown and explicit recording loss, no auto safety decisions.

## 5. Synchronized evidence and review

Reuse [motion-learning contract](../specs/vessel-motion-learning.md) and existing recorder, not a second telemetry DB. Session manifest should identify boat/voyage/session, camera ID/firmware, mount/lens/calibration revision, UTC start/end, media PTS/timebase, capture-time mapping, clock source and estimated error, receive time, sequence/gaps, codec/resolution/fps/bitrate/exposure and origin. Segment manifest references existing telemetry sessions/time intervals and forecast snapshots. Preserve actual versus assumed timings: camera clock via local NTP, no internet dependence; GPS or qualified local clock when available. Arrival timestamp is not necessarily exposure time; characterize network/encode buffering, clock drift and resets, test visible timing target and IMU correlation. Candidate synchronization target for general review ≤100 ms measured uncertainty; for per-frame attitude correction at 20–50 Hz aim ≤20 ms or stricter if measured motion requires, not a claim ordinary IP cameras can meet it. Withhold precise bearing if alignment/pose insufficient. A camera-mounted rigid IMU may be needed on flexible mast; main hull IMU alone cannot measure mast whip. Store high-rate raw samples separately and reference synchronized intervals.

Context: GPS, heading/reference, SOG/STW, COG, wind, attitude and raw IMU where available, sail configuration/reef events, propulsion, wave/forecast provenance and actual lighting/visibility. Actual AIS contacts can be associated with calibrated viewing direction only with quality/clock and association uncertainty. Radar remains unavailable to SailboatOS; optional manual observations from skipper remain labelled. No AIS match means unknown identity. Manual clip markers include class, relative bearing if supportable, estimated size/visibility, conditions, uncertainty and provenance; do not ask watchkeeper to label while unsafe. Use offline annotation later. Keep original full-resolution video, link derived thumbnails/labels, sample routine negative scenes (glare/whitecaps/spray/waves, empty-looking water) without labelling unobservable areas clear. Dataset splits by passage/time/conditions to avoid adjacent-frame leakage; protect privacy, no face recognition, audio off, no cabin coverage or public distribution by default. Review local law/crew consent and licence for any shared datasets.

## 6. Future perception and attention

Daylight first: offline detector (small YOLO/segmentation research, tiled high-resolution inference vs whole-frame downscale), horizon/water segmentation, tracking, camera calibration and vessel-motion compensation. Keep original footage; don't train solely on clips where model detected an object. Evaluate by object size, apparent pixels, range only when independently evidenced, sea state, lighting, occlusion, heading and camera availability. Measure missed annotated objects, false advisories/hour, latency, track persistence, coverage and loss, end-to-end power/temperature; use held-out passages and documented limitations, not generic benchmark alone. No deliberate close approaches or hazardous trials. Public maritime datasets cited in original concept need licence and domain review.

Detection is evidence, not clearance or automatic collision risk. No unsupported distance/CPA/TCPA from monocular video, no default range bands without validated evidence. A future valid visual concern feeds [Watchkeeper decision contract](../features/watchkeeper-human-interface.md) with source/frame evidence, approximate relative bearing if supportable, time/uncertainty, expiry and coverage; shared Attention Management may request human review. Keep non-detections, degraded coverage and failed model explicit; do not classify vision advisories as hard independent alarms. Human lookout, Axiom/radar/AIS remain authoritative independent aids. No autonomous course action, no sleep permission. Future multi-camera or passive low-light/thermal fusion requires separate evaluation; never claim coverage in fog, darkness or spray.

## 7. Proposed roadmap slices and budget

| ID | Priority / window | Small outcome |
| --- | --- | --- |
| CAM01 | After current integration; optional pre-season bench alongside E10 in sequential slices | Select one camera candidate and test RTSP/ONVIF, actual optics/short shutter, stream-copy SSD recording and power/fault isolation using existing Windows/Pi bench; no Jetson prerequisite. |
| CAM02 | Before installation if capacity, otherwise defer | Local view, recording start/stop/health, bounded segment storage, event mark and export/replay manifest; verify disconnect, restart, disk pressure, clock error, no regressions to independent alarms. |
| CAM03 | June 2027 earliest survey / supervised 2027 sailing season | Survey and separately approve safe mount/power/network installation; record representative passages with IMU/sail/weather context if ready. No automated detection reliance. If hardware unavailable use manual camera clips with explicit timing limitations. |
| CAM04 | Late 2027/2028 review and offline experiments | Label footage, evaluate daylight baseline against held-out passages; decide compute need and lens improvements from results. |
| CAM05 | 2028 advanced trials, subject to evidence and owner authorization | Optional switched Jetson, verified live detection and advisory UI, then low-light/thermal/second camera if value established. No control authority. |

CAM01–03 collection readiness is time-sensitive but optional; current #49 integration, E02–E05, E07 and E10 and May stabilization must not be displaced. No automatic dispatch or new agent stream. Preserve June-earliest commissioning and separately approved operational release; do not postpone core for video. This roadmap advancement is recording only, not advancing operational detector acceptance.

Indicative planning allowances (not quotes): outdoor 4 MP varifocal camera €150–400, large-sensor 4K €300–900 or premium Axis €900–1,600+, marine wide camera €500–850, 1 TB SSD €70–150, PoE/cabling/mount/protection €100–250. Illustrative budget-class complete recording kit €320–800 excluding existing Pi, IMU, labour, shipping and survey. SIONYX Digital later ~€2,000–2,500 ([EU retailer listing €2,330](https://maritronix.eu/en/product/sionyx-nightwave-digital-marine-night-vision-camera/)); FLIR thermal several thousand euros (obtain quote). [Finnish CAM300 listing](https://www.marinea.fi/raymarine-cam300) shows pricing in roughly €665–810 range; VAT/offer to confirm. Do not select solely on these allowances. Verify current supplier, support lifecycle, firmware, local protocol, corrosion and exact field of view before purchase.

**Recommendation:** begin with one affordable large-sensor 4 MP varifocal or a supported 8 MP equivalent, external SSD, independent recording and synchronized IMU/context. Prioritize image quality and usable data over expensive real-time AI hardware. No vendor selection, order or permanent mounting made.

## 8. Evidence limits

Manufacturer web pages linked above checked 23 December 2026; not all candidate variants, prices or protocols have been independently tested. No physical network/camera test, recording benchmark, detection validation, installation or code change performed. Storage, optical and power examples are calculations/assumptions, not observed performance. Existing [AGENTS.md](../../AGENTS.md), [DELIVERY.md](../../DELIVERY.md) and [SAFETY.md](../../SAFETY.md) remain authoritative.
