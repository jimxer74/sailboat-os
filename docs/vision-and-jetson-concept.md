# Vision and Jetson concept (preliminary design)

**Status: Preliminary design / concept only. Not implemented.** Nothing in this repository captures video, runs a detector, or talks to a Jetson. Sailboat OS v0 is observe and advise only, and so is this concept. It does not steer, command the autopilot, or stop the engine. Nothing has been bought for it.

Date: 2026-12-12. Jani sent a concept note (an NVIDIA Jetson Orin Nano Super plus a forward camera for floating-hazard detection). This page keeps that concept whole, checks the technical claims against vendor and project sources, and sets it against the HR38 and the v0 Raspberry Pi 4 core. Items that cannot be settled from a desk are marked **[Unverified / check on boat.]**

**Research update (23 December 2026):** [Camera equipment and synchronized video evidence](research/camera-and-video-recording.md) supersedes preliminary camera selection, optical pixel/range estimates, recording sequence and advisory delivery wording in this historical concept. Collect useful footage in 2027 if ready, without requiring Jetson first. Use shared decision/attention policy for eventual vision advisories, never the independent deterministic alarm rule path. No guaranteed detection distance; no monocular CPA/TCPA or unsupported range bands. Optional compute, radar isolation, existing safety boundaries and independent human lookout remain unchanged.

## Bottom line

- The idea is sound as an **advisory daylight look-out aid** for short-handed sailing. It is a research project, not a product: no off-the-shelf model reliably finds small, unlit fishing buoys, ropes, or logs in chop, and the maritime datasets that exist are small and mostly not from a sailboat's eye level.
- **Two tiers fit the HR38 better than one box.** The Raspberry Pi 4 stays the 24/7 low-power core (Signal K, alarms, logbook, phone UI). The Jetson and the forward camera sit on a switched 12 V breaker and run only on a daylight passage. The Jetson reads Signal K from the Pi over the private LAN, so the HR38 does not need a second NMEA 2000 gateway such as the Actisense NGX-1. A single-box Jetson with an NGX-1 is still possible and is documented below as the alternative.
- **Actisense NGX-1 with Signal K is plausible but not proven.** The canboatjs maintainer wrote in June 2025 that the NGX-1 "should work, although I don't know of anyone that has tested it". The canboatjs README lists the NGT-1 and W2K-1, not the NGX-1. Actisense says an NGX is discovered and set up the same way as an NGT. Do not buy one for this project until a bench test passes.
- **Jetson Orin Nano Super power input.** NVIDIA's carrier board specification (SP-11324-001 v1.3) gives the DC jack as **9–20 V** (a 19 V supply is provided), 5.5 mm by 2.5 mm, centre positive, **3.5 A max**. Some third-party pages say 9–19 V and one NVIDIA forum reply says 5–20 V (5–20 V also appears in NVIDIA's specification for the optional PoE converter input, so it is not the DC jack figure). A regulated 12 V supply is inside the official window. A regulated 19 V converter, matching the supply the kit ships with, is still the cautious choice on a boat. See [Power and electrical design](#power-and-electrical-design).
- **8 GB of shared memory is tight** for the operating system, a video pipeline, a TensorRT detector, and a language model all at once. Keep the hazard pipeline small and isolated from the language model so an alarm never waits on LLM memory. Details below.
- **Night:** daylight first. Radar and AIS stay the principal electronic detection at night, and thermal does not reliably see cold buoys or debris.
- **Radar:** the Raymarine Quantum stays connected to the Axiom only. Sailboat OS does not bridge or intercept its Wi-Fi.

## Concept as received

The objective is a local, expandable AI-assisted sailing system that improves situational awareness, supports short-handed sailing, and gives intelligent warnings. It runs aboard, independent of the internet. It supplements, and does not replace, the certified navigation equipment, radar, AIS, look-out, and collision-avoidance duties.

Proposed parts: a Jetson Orin Nano Super 8 GB on NVMe, Signal K as the integration layer, an Actisense NGX-1 USB as a possible NMEA 2000 gateway, MQTT for internal messages, Python for ingest and sensor fusion, a local LLM for explanations, a local web dashboard for the cockpit or a tablet, one forward IP camera, and a vision stack of YOLO, ByteTrack, OpenCV, GStreamer, and TensorRT.

The six phases, the safety principles, and the open decisions are kept below, with findings added to each.

## Equipment and the radar boundary

Confirmed on the HR38 (from Jani's notes; the electrical diagram is approximate, see [electrical.md](electrical.md)):

- Chartplotter: Raymarine Axiom 7.
- Radar: Raymarine Quantum, connected to the Axiom **by Wi-Fi only**.
- Marine network: SeaTalk NG (NMEA 2000).
- AIS on the 50 A DC panel (3 A breaker on the diagram), with VHF, radar (5 A), MFD, wind, log, and depth.
- Autopilot: Raymarine EV-200, driven from the Axiom.
- House supply: 400 Ah LiFePO4, two 350 W solar panels, a Rutland 1200 wind generator, and a Renogy DC-DC charger.

**Keep the Raymarine and Quantum network completely independent.** The Wi-Fi-only Quantum is not the wired radar interface that third-party software can use, and Sailboat OS should not try to join, bridge, sniff, or relay that Wi-Fi link. Concretely:

- No Sailboat OS computer joins the Quantum's Wi-Fi network.
- Nothing from the private LAN is cabled into the Axiom's Ethernet port. **[Unverified / check on boat: which ports the Axiom 7 has in use.]**
- The only electrical meeting point with the Raymarine system is a passive tap on the SeaTalk NG backbone: the MacArthur HAT on the Pi (v0 plan), or a gateway such as the NGX-1 in the single-box alternative.
- If the Jetson, the Pi, or the router fails or is switched off, the Raymarine equipment carries on unchanged.

Radar targets will therefore not appear in Signal K. A future radar feed would need a wired radar or a different supported sensor. Until then, the Jetson's hazard logic can use AIS (from the backbone), GPS, heading, and speed, and it must say plainly that radar is not an input.

## Compute architecture

### Option A (recommended): two tiers

| Tier | Hardware | Role | Power |
| --- | --- | --- | --- |
| Core, 24/7 | Raspberry Pi 4 (4 GB), already ordered, with the MacArthur HAT later | Signal K, alarm engine, logbook, phone PWA, ntfy queue | about 3–5 W, about 6–10 Ah/day at 12 V |
| Vision node, switched | Jetson Orin Nano Super 8 GB on NVMe, plus the forward camera (and its PoE injector, if used) | Camera decode, detection, tracking, hazard events, optional local LLM | about 20–35 W for the group (see below) |

How it fits together:

- The Pi owns the SeaTalk NG connection. The Jetson is a **client of Signal K**, over WebSocket on the private LAN. It needs no CAN or USB gateway of its own, so the NGX-1 drops out.
- The Jetson publishes hazard events back to Signal K as notifications. The Pi's alarm engine treats them as advisory alarms, the same way the phone PWA shows any other alarm.
- The Jetson sends a heartbeat. If it is switched off on purpose, the app says "vision off" and does not complain. If the heartbeat stops while the node is meant to be on, the app shows "vision offline" as a status, not as an alarm for the boat.
- The Pi and its alarms never wait for the Jetson. All v0 alarms (anchor, batteries, bilge, wind) keep working with the Jetson off or broken.
- Phones and tablets still talk to the Pi. A hazard overlay or camera view can be added to the PWA later.

Power, with the rough numbers from the project notes: a Jetson in a 15–25 W mode, a 5–8 W marine camera, and a 4–6 W private router come to about **25–40 W, 2–3.5 A at 12 V, 50–80 Ah a day if left on all day and night**. The router should stay on the always-on side with the Pi, because phones reach the Pi through it, so the switched group is the Jetson and the camera, about 20–35 W, and the router's 4–6 W (about 8–12 Ah a day) is added to the core. On a 400 Ah bank with 700 W of solar and a wind generator, that is acceptable underway in daylight. It is wasteful at anchor or overnight when vision is not running, which is why the Jetson group sits on its own switched breaker. A 10-hour daylight passage for the switched group costs about 17–29 Ah on these figures. The Jetson only reaches the top of that range under a heavy load, and a lighter detector in the 15 W mode should sit lower. Measure it with the SmartShunt before trusting any of this. **[Unverified / check on boat.]**

The Pi stays small on purpose. v0 does not move to a Jetson, and nothing in the v0 plan changes.

### Option B: single box (Jetson + Actisense NGX-1)

This is Jani's original arrangement: the Jetson does everything, and an Actisense NGX-1-USB connects the SeaTalk NG backbone to it.

- Pros: one computer, one Signal K, and no second box to power.
- Cons: the whole system is as available as the Jetson. It is a 25 W-class computer that would have to run 24/7 for alarms, and a dev kit is rated for 0 to 35 °C (see Power). Anchor and battery alarms would depend on a heavier box than the Pi. An NGX-1 costs more than the MacArthur HAT and is less proven with Signal K.
- It also breaks the v0 principle that the small Pi is the only computer the alarms depend on.

Verified findings on the NGX-1 and Signal K:

- The Actisense NGX-1 comes as an NGX-1-USB and an NGX-1-ISO. The USB version is galvanically isolated, uses LEN 1 (about 31 mA average), and takes 9–30 V network power. It can run as an NMEA 2000 to PC interface or as an NMEA 0183 to NMEA 2000 gateway, and it is configured with Actisense Toolkit.
- Actisense's knowledge base says the discovery procedure is the same as for the NGT-1: open the port at 115200 baud (then 230400), send the BST-BEM GetOperatingMode command, and check the model ID (NGX-1 is model 59, NGT-1 is 14). The gateway must be in **Transfer Receive All** mode to pass all PGNs to the application.
- canboatjs issue #292 ("New Actisense NGX-1(-USB) support", closed June 2025): the maintainer said the device "should work, although I don't know of anyone that has tested it", and had found no description of the USB protocol at the time.
- The canboatjs README lists the Actisense NGT-1 and W2K-1 as supported gateways, and does not list the NGX-1.
- There is field use. A 2024 signalk-server issue (#1829) reads NGX-1 data in Signal K, and a July 2026 Signal K discussion (#230) describes an NGX-1-USB on a Raspberry Pi with Signal K. That second report also describes intermittent four-second bus dropouts with the cause not found when it was read, plus "Cannot lock port" errors that went away after disabling ModemManager and the Signal K "collect network statistics" polling.
- The NGX-1 can transmit as well as receive. For an observe-only system, keep it in a receive-only configuration and check what the firewall rules in Toolkit allow.

Conclusion: an NGX-1 probably works, nobody in the sources gives a clean confirmation, and the gateway is the least interesting part of the project. Bench-test one against a real or simulated N2K bus (or ask Actisense and the Signal K community in writing) before buying. Option A avoids the question.

## Private onboard LAN

The proposed private network stays as drafted, on **192.168.50.0/24**, and it never touches the Raymarine network:

| Device | Address | Note |
| --- | --- | --- |
| Router | 192.168.50.1 | DHCP for phones, tablets, and guests |
| Pi 4 core (Option A) | 192.168.50.5 | Proposed, not in the original note. Signal K on port 3000, PWA on 8080 |
| Jetson | 192.168.50.10 | Vision node |
| Forward camera | 192.168.50.20 | Proposed. Fixed address, RTSP and ONVIF |
| Tablet | 192.168.50.100 | From the original note |

- Signal K dashboard, as in the original note, is `http://192.168.50.10:3000` in the single-box option. In Option A it is the Pi at `192.168.50.5:3000`.
- The camera stream goes to the Jetson for inference. A go2rtc relay on the Pi (already in the ROADMAP's Cameras note) can serve the same camera to phones, so the Jetson can be off and the camera is still viewable. Use the camera's second stream for viewing and its main stream for detection.
- The LAN has no route to the Raymarine side and no internet route is needed. An uplink (Starlink Mini, hotspot) stays a Pi concern, and outward alerts stay on the ntfy path.
- MQTT, as in the concept, is optional. Signal K plus a hazard event log may be enough. If MQTT is used, keep it on the LAN and do not make the alarm path depend on it.

## Forward camera and visual hazard detection

### What it is for

Collision awareness for short-handed sailing, rather than general surveillance. The target is whatever AIS and radar do not show: fishing buoys, unlit marker buoys, floating rope and nets, logs and timber, floating debris, small boats without AIS, and partly submerged objects.

Six initial classes, as in the concept:

1. Fishing buoys.
2. Navigation and marker buoys.
3. Floating logs and timber.
4. Fishing nets and ropes.
5. Small vessels.
6. Other floating objects.

Expect the classes to be very unequal in difficulty. Small vessels and larger marker buoys are findable. A single fishing float, a half-sunk log, or a rope on the surface may be a few pixels, or invisible against glitter, and nets and ropes are hard to box at all. Treat classes 3, 4, and 6 as research, and plan to merge them into a single "floating object" class if the data does not support separating them.

### Warnings: uncertain, advisory, no false precision

Detection is not collision-risk assessment. A single ordinary camera does not give distance or time to collision. It gives a bearing, an apparent size, and a track in the image. The advice from the concept stands: communicate uncertainty and avoid unsupported precision. For example:

> Possible floating hazard ahead, starboard of bow. Maintain visual observation.

Rules for the wording and the logic:

- Say "possible", give a coarse relative bearing (for example "ahead, starboard of the bow"), and show a confidence level or a data-quality note.
- Do not print a distance, a closest point of approach, or a time unless it comes from AIS or another real ranging source. Visual range, when shown, is a band ("roughly 50–150 m") and is marked as an estimate.
- Prefer a quiet "watch" state over a loud alarm. Repeated false alarms on whitecaps will teach the crew to ignore the system.
- Compare each visual contact with AIS. A contact that matches an AIS target is labelled as that target. A contact with no AIS match is "no AIS", not "not safe" and not "safe". Absence from AIS never means the object is not there.
- Show data quality: camera ok or degraded (glare, rain, lens), heading and attitude fresh or stale, and the lighting mode.

### Camera choice and physics

The concept calls for one forward-facing, IP67, RTSP, Ethernet marine camera at 4 MP or 8 MP with good dynamic range, a moderate field of view, and a stable mount.

**Resolution against object size.** A 0.3 m wide float seen with a 90° horizontal field of view:

| Range | 4 MP (2560 px wide) | 8 MP (3840 px wide) |
| --- | --- | --- |
| 50 m | 9.8 px | 14.7 px |
| 100 m | 4.9 px | 7.3 px |
| 200 m | 2.4 px | 3.7 px |
| 300 m | 1.6 px | 2.4 px |

Those are width in pixels, before waves hide half of the float. A detector wants more than about 8–10 px on the object. A 90° lens at 4 MP therefore sees a small float reliably only inside roughly 50 m, and 8 MP inside roughly 100 m. At 6 knots (3.1 m/s) 50 m is 16 s away and 100 m is about 32 s. That is enough for a helm to react, and not much more. A narrower lens (for example 60°) gives more pixels at range but loses the sides, so the field of view and the resolution have to be chosen together. A second, wider camera for the close range is the Phase 6 idea in the concept. **[Unverified / check on boat: actual camera, lens, and field of view are still open.]**

**Frame rate: 10–15 fps is plenty.** The concept asks for 25–30 fps. For hazards that are static in the water, at 5–7 knots the boat moves about 0.2–0.3 m per frame at 10–15 fps, and objects take tens of seconds to arrive. Tracking needs consistent detections across a second or two, not 30 per second. Running inference at 10–15 fps cuts GPU load, heat, and power compared with 25–30 fps, which matters a lot in a hot enclosure and on a battery. Decode and record at the camera's rate if wanted, and run inference on every second or third frame. The thing that really matters is a short shutter time (about 1/500 s or faster) to avoid blur from pitching, and a camera whose shutter and exposure settings can be fixed. Shutter control is worth more than extra frames.

**Heel and pitch.** The boat pitches and heels, and so does the horizon in the image. Use heading and attitude from Signal K (`navigation.attitude`, `navigation.headingTrue` or magnetic) to place the horizon and to turn image positions into a bearing relative to the bow. A mast-mounted camera also whips, so an IMU on the camera mount (a small, cheap one, wired to the Jetson) is better than attitude from the backbone. Whether the Raymarine system publishes attitude at all is **[Unverified / check on boat.]** If the horizon is also found in the image, the two can be cross-checked.

**Why monocular ranging fails at sea.** Range to a floating object can be estimated from its position below the horizon, but the answer swings with the pitch error. For a camera at height h over a flat sea, range = h / tan(angle below the horizon). With a ±1° pitch or horizon error (small for a pitching boat):

| Camera height | True range | Angle below horizon | Range if the pitch is off by 1° |
| --- | --- | --- | --- |
| 2 m | 50 m | 2.29° | 35 m | 89 m |
| 2 m | 100 m | 1.15° | 53 m | 786 m |
| 2 m | 200 m | 0.57° | 73 m | beyond the horizon line |
| 6 m | 50 m | 6.84° | 44 m | 59 m |
| 6 m | 100 m | 3.43° | 77 m | 141 m |
| 6 m | 200 m | 1.72° | 126 m | 479 m |

At 2 m, a target 100 m away could read anywhere from about 53 m to nearly 790 m. At 6 m, the same target reads about 77–141 m. Waves hide the waterline, and a buoy that sits on a swell is not on the same plane as the horizon. Size-based ranging needs the true size, which differs for every float, and a wrong class gives a wrong range. So: bearing and a rough band, not a distance. Better ranging needs stereo, a second sensor, or a wired radar, and none is planned. A higher mount helps but does not fix this.

### Mounting

| Position | For | Against |
| --- | --- | --- |
| Masthead | Best horizon and range | Hard to service, large motion (the mast whips), long cable, wind instruments and antennas are nearby |
| Spreader height | Good view over the bow, much less motion than the masthead, reachable in a harbour | Spreaders and the sails can be in view, the cable has to run in the mast |
| Bow or pulpit | Good close view, easy to reach, short cable | Low, so little horizon; spray and wave tops dominate the image, and the camera is exposed to anchor and sail handling |

On an HR38, the spreader level, forward-looking, is the best practical compromise. For a camera at about 6 m the horizon is roughly 8–9 km away and range bands behave much better than at 2 m (see the table above). The actual spreader height and mast cable route are **[Unverified / check on boat.]** Start with a temporary mount, record video, and decide from the footage. A forward-deck PoE camera is already listed as planned in the README. It can be the first test camera, with the understanding that its low view will give worse results than a spreader mount.

### The machine-learning reality

A model trained on generic everyday images (COCO) does not do this job. COCO has "boat" and little else that looks like a floating hazard, and its examples are large and clear. In practice detectors tend to miss small, partly submerged, low-contrast objects, and they can hallucinate on whitecaps and sun glints (LaRS reports obstacle hallucinations in high-ambiguity scenes such as reflections). A maritime dataset and, eventually, footage from the HR38 itself are required.

Public maritime datasets, checked against their own pages:

| Dataset | What it is | Use here |
| --- | --- | --- |
| LaRS (Lakes, Rivers and Seas), ICCV 2023 | Over 4,000 per-pixel labelled key frames (plus nine preceding frames each, over 40,000 frames) with 11 classes, including Buoy, Boat/ship, Row boats, Paddle board, Swimmer, Animal, Float, and Other, and 20 scene attributes | The most varied. Closest to this problem, with buoys and floats. Its own results say small obstacles such as buoys, swimmers, and animals are often missed and labelled as water, and performance falls substantially at night |
| MaSTr1325 | 1,325 per-pixel labelled images from a small coastal USV in the Gulf of Koper, Slovenia, synchronised with IMU data | Low viewpoint close to the water. Obstacle, water, and sky only. Useful for water segmentation |
| MODD and MODD2 | Marine obstacle videos from a USV, v2 adds stereo and harder scenarios | Video, and segmentation based. Good for testing |
| SeaDronesSee | Drone (aerial) images for search and rescue, with object detection and tracking tracks, 8,930 training images in the v2 detection set | Wrong viewpoint for a mast camera. Little direct value beyond pretraining |

None of these targets fishing nets, ropes, or logs, and none comes from a cruising sailboat's eye level in Baltic or Mediterranean chop. Licence terms for each were not checked here and must be before any model is trained or shared. **[Unverified / check licences.]**

The LaRS paper makes a useful point: buoys, people, and animals vary so much in appearance that the task is closer to anomaly detection than to ordinary object detection. A practical plan, for later:

1. Start with a detector (a small YOLO family model, exported to TensorRT in FP16 or INT8) for the classes it can learn.
2. Add a water segmentation or "not water" layer as a research track, which finds objects the detector has no class for.
3. Use ByteTrack-style tracking to hold a contact across frames, and require several consistent frames before warning.
4. Fine-tune on **footage recorded on the HR38**, labelled by Jani, in the real conditions: Baltic and Mediterranean light, chop, glint, rain, spray, and the real camera.

Known failure conditions to test on purpose: sun glint, whitecaps, low sun ahead, rain or spray on the lens, a wet dome, salt haze, shadows from the sails, and heavy pitching.

## 8 GB of shared memory: vision and a local LLM

The Jetson Orin Nano Super has 8 GB of 128-bit LPDDR5, with 102 GB/s of bandwidth in the Super modes (68 GB/s before), shared between the CPU and the GPU. There is no separate video memory. What fits:

- A JetPack system sits at about 2.5–3.5 GB at idle, and about 7.6 GB is usable in total (third-party measurements, so verify with `tegrastats`).
- A small YOLO TensorRT engine (a YOLOv8s INT8 is about 50 MB on disk) takes roughly 200–500 MB at run time, and each camera stream adds about 40–60 MB of decode buffers (third-party estimates).
- A 3–4B-parameter model at 4 bits takes about 2 GB of weights, plus a key-value cache that grows with the context. Vendor-written guides show a 4B model "fitting" in 8 GB when nothing else is running. A 1.5B–3B model at Q4 is much more comfortable.

Add those up (about 3 GB system, 1 GB for the video and vision pipeline, 2–3 GB for a model with context) and the total comes close to the usable limit, with no room for a spike. If memory runs out, the kernel can kill a process, and that can be the vision process.

The design rules that follow:

- **Vision and the hazard rules are the priority.** Keep the detector small (YOLO nano or small, FP16 or INT8) and the pipeline lean (hardware decode, at most one or two streams).
- **The language model is optional and on demand.** Load a 1.5B–3B Q4 model only when asked ("explain this warning", "summarise the watch"), and unload it. Do not hold a large model resident next to vision.
- **Strict isolation.** The hazard logic is deterministic code that never calls the LLM. An alarm must never wait on LLM memory, load time, or latency. Run the LLM in a separate service with a memory limit, so it is the first thing to be killed, not the detector.
- **Use the underway/anchor split.** Vision runs underway in daylight. The LLM is most useful at anchor or in port, when vision is idle. Both fit on a node that is switched on in either case. If the Jetson is off at anchor to save power, the LLM questions can go to the cloud over Starlink, with the local model as the offline fallback, as in [local-llm-hardware.md](local-llm-hardware.md).
- Put swap or zram on the NVMe, watch `tegrastats`, and test the worst case: detector, tracker, a viewing stream, and the LLM loading, all at the same time.

## Night-time detection

Night is a separate problem and not the first one. Endorsed as in the concept:

- Build and prove the **daylight** forward-looking hazard prototype first, before any thermal or 360° camera spending.
- At night, **radar and AIS remain the principal electronic detection**, along with the crew's look-out and the navigation lights. The camera view is a supplement. LaRS reports performance dropping substantially at night even for good models.
- Technology options for later: a low-light (starlight) camera, an infrared camera with illumination, and a thermal camera. Illuminated infrared on the water backscatters in rain and spray. Thermal sees warm objects (people, engines, vessels) well but **does not reliably show cold fishing buoys, rope, or debris**, which sit at about the water's temperature. It costs a lot for a use that is not the main target.
- No detection warning should sound at night unless it has been validated at night. Until then the system says "vision: daylight only".

## Power and electrical design

The concept's rules stand, with the HR38 detail added:

- **A dedicated, fused 12 V branch from the house distribution, never from the NMEA 2000 backbone.** The backbone has a tiny power budget, and the Jetson must not share a failure with the navigation network. The Jetson and the camera (and its PoE injector, if used) share one **switched** breaker, so the vision group can be off while the Pi and the router run. The 50 A DC panel (AIS 3 A, radar 5 A, MFD 7 A, and so on, per the approximate diagram) is full of navigation circuits. A separate branch from the bus bar or distribution block is preferable to adding load to those circuits. **[Unverified / check on boat: free breaker positions and spare cable runs.]**
- **A regulated DC-DC converter.** The NVIDIA specification gives the DC jack as 9–20 V, centre positive, 5.5/2.5 mm barrel, 3.5 A maximum, so the board accepts 12 V directly, and a 19 V supply is what ships with it. On this boat the house bank swings from about 12 V under load up to 14.6 V on charge, with possible spikes from the inverter, the alternator, and the wind generator. The cautious arrangement is a marine-grade, wide-input, **regulated 19 V** converter with real headroom (about 65 W or more, for an average draw of well under half that), so the Jetson sees a stable input regardless. A converter with a stable, regulated output inside the 9–20 V window is also acceptable. Do not feed 14.6 V and spikes straight to the barrel jack.
- **Protection.** A fuse close to the supply (size from the converter and the cable, roughly 10 A for a 65 W load at 12 V, to be confirmed), reverse-polarity protection, and transient suppression. The wind generator and an inverter are noisy neighbours.
- **A 3.5 A limit at the jack** (about 66 W at 19 V) is the ceiling for the board and everything on its USB ports. The camera should be fed separately and not through the Jetson's USB or header pins. A forum report from September 2026 describes a Super dev kit throttling on "over-current" even at 15 W, with no resolved cause when read. Use a good supply and do not run a MAXN Super mode on an undersized one.
- **Power modes.** The Orin Nano Super modes are 7 W, 15 W, 25 W, and MAXN SUPER (an uncapped mode that needs good cooling). A small detector running at 10–15 fps should not need more than the 15 W mode. Start there, and measure.
- **Automatic low-voltage shutdown.** Two levels. First, the Pi (which already reads the SmartShunt state of charge and bank voltage) asks the Jetson to shut down cleanly when the bank is low. Second, a low-voltage disconnect on the branch as a backstop, for example a battery-protect unit. A sudden power cut can corrupt an NVMe filesystem, so the clean shutdown comes first. The Jetson should be set to power on by itself when 12 V returns. The house bank's own BMS protection is not a substitute.
- **Thermal management.** The dev kit's rated operating range is **0 to 35 °C**. A Greek saloon or lazarette in summer goes above that. Mount the Jetson in a ventilated, dry place, not an unvented box, and keep a fan on it. Consider the 15 W mode, shade, and a derating plan. For a permanent install, an industrial carrier board and a conformal coat would be a later step. **[Unverified / check on boat: the mounting place and its summer temperature.]**
- **Camera power.** A PoE camera needs a PoE injector or switch, and the proposed router may not provide PoE. A 12 V camera needs its own fused supply. Run the cable up the mast through a proper connector, with a drip loop and strain relief, and keep it away from the VHF antenna cable.

The EV-200 and the Raymarine system have their own wiring. The Jetson group does not tie into those circuits, and the two never share a switch.

## Phases

Jani's six phases, kept in order and adjusted for the two tiers. Phase 1 is largely the existing v0 work.

**Phase 1, core platform.** The Pi 4 core, the private LAN, Signal K, NMEA 2000 reception through the MacArthur HAT, and AIS and navigation data checked in Signal K. The Jetson and NVMe are not needed yet. (In the single-box option, this phase includes installing the Jetson and the NGX-1.)

**Phase 2, local AI.** Install the inference environment on the Jetson and test a small quantised LLM. Build the Python ingest from Signal K, and the event store. MQTT is optional. Measure memory with `tegrastats` and write down the real numbers.

**Phase 3, visual awareness.** One forward camera on a temporary mount, an RTSP stream, a first detector, a tracker, and an annotated video view. **Record first.** Save raw footage on every passage, with the Signal K position, heading, speed, and attitude alongside it. This can happen before the Jetson is bought: the footage can be used to try detectors on the home PC, and it is the dataset for Phase 5.

**Phase 4, hazard assessment.** Relative bearing from heading and attitude, comparison of visual contacts with AIS, a conservative warning logic that needs several consistent frames, and cockpit audio and visual alerts through the Pi's alarm path. Nothing in this phase steers or commands anything.

**Phase 5, field testing.** Real sailing footage, with detection rate and false-alarm counts per hour, sunlight, glare, waves, rain, and motion. Fine-tune for buoys and debris on the HR38 data. A written result ("found X of Y buoys inside 100 m, Z false alarms per hour") decides whether the project continues.

**Phase 6, expansion.** A second, wider camera; a low-light or thermal camera; more environmental sensors; better sensor fusion; and a better local voice assistant.

## Safety principles

All of Jani's principles stand, and they are consistent with the repository's observe-and-advise rule:

- This is an advisory system. It must never be the only collision-avoidance mechanism.
- It must not autonomously control the autopilot. It does not steer, and nothing here changes the parked EV-200 and MOB notes.
- The Raymarine equipment, the Axiom, the Quantum radar, AIS, and the autopilot must keep working if the Jetson, the Pi, the router, or the camera fails.
- Warnings show uncertainty and data quality, and avoid unsupported precision.
- Detection performance is validated in real conditions before it is relied on, and the system reports when it is degraded or off.
- AIS absence does not mean an object is safe, and a camera that sees nothing does not mean nothing is there. Look-out (COLREGs Rule 5) is the skipper's job.
- The hazard logic is deterministic and does not wait on an LLM, a cloud, or the internet.
- A quiet failure is worse than a loud one: a stale camera, lens fouling, or stale heading must be shown on the screen.

## Open design decisions

From the concept, with what is now known:

- **Camera mounting location.** Spreader height looks best, to be settled from test footage and an actual mast inspection.
- **Lens and field of view.** Trade resolution against coverage using the table above. Choose a camera with a fixed, lockable shutter and exposure setting.
- **One or two cameras at first.** One. A second, wide camera waits for field results.
- **NGX-1 USB compatibility.** Avoided by Option A. If Option B is chosen, bench-test first, and ask Actisense and the Signal K community.
- **Estimating visual range.** Treat it as a rough band or leave it out. Real ranging needs another sensor.
- **Warning interface and audio.** Through the Pi's existing alarm path and the phone PWA, advisory only, and with a different sound from the boat-safety alarms.
- **Night strategy.** Daylight first. Revisit with real night footage only after the daylight result.

New questions from the review:

- Two tiers or one box. Recommended: two.
- Whether attitude is on the SeaTalk NG bus, or a camera-mounted IMU is needed.
- Where the Jetson lives, and what its summer temperature is.
- Whether the planned forward-deck PoE camera and the vision camera are the same device.
- Dataset licences, and who labels the HR38 footage.
- Whether a power or insurance question applies to a permanent mast cable and a new DC branch.

## On-boat verification

All of these are open. **[Unverified / check on boat.]**

- Free breaker positions and a cable route for a new switched 12 V branch.
- Actual 12 V bus range under load and charge, and the Jetson group's real draw (SmartShunt before and after).
- Whether the Raymarine system publishes attitude (PGN 127257) on SeaTalk NG, and the heading source and rate.
- Spreader height above the water, the mast cable route, and the available entry points.
- The Axiom 7's Ethernet and network ports in use, and confirmation that the Quantum is Wi-Fi only.
- Where the Jetson can live and the summer temperature there.
- The AIS receiver's PGNs that reach SeaTalk NG (target data in the Pi), for the AIS comparison.

The wider product concept this fits into is [product-concept.md](product-concept.md).

## Sources

- NVIDIA, Jetson Orin Nano Developer Kit Carrier Board Specification, SP-11324-001 v1.3 (DC jack 9–20 V, 3.5 A, 0 to 35 °C kit range, 8 GB LPDDR5, 102 GB/s in MAXN SUPER).
- NVIDIA, Jetson Orin Nano Super Developer Kit product page (67 TOPS, 102 GB/s, 7–25 W) and NVIDIA developer forums (power input and over-current threads).
- Actisense, NGX-1 product page and the "NGX Operating Mode" knowledge-base article.
- canboat/canboatjs, README and issue #292. SignalK/signalk-server issue #1829. SignalK/signalk discussion #230.
- LaRS (Žust, Perš, Kristan, ICCV 2023), MaSTr1325 and MODD (ViCoS Lab), SeaDronesSee.
- Third-party memory sizing notes for Jetson (edgeaistack.ai, Juxi wiki). These are not NVIDIA figures; measure on the real board.
