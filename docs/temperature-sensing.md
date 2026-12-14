# Temperature sensing (HR38)

Research done 2026-12-10. Nothing has been bought.

## Recommendation

Use a mix of both. Wireless BLE sensors for the cabin, outside air, and fridge. Wired DS18B20 1-Wire for the engine room, the exhaust hose, and the alternator, because those places are hot and will be closed in behind the E1 insulation. The Renogy batteries already report cell temperatures over BLE, so they probably need no extra sensor.

## Wireless (BLE)

- Signal K plugin `bt-sensors-plugin-sk` v1.4.0 supports RuuviTag and RuuviTag Pro, Shelly BLU H&T, Xiaomi LYWSD03MMC, Victron BLE devices, and Renogy smart batteries ([npm](https://npmjs.com/package/bt-sensors-plugin-sk)). It works with the Pi 4's built-in Bluetooth. No HAT is required.
- Caveat from the plugin README: the Pi's onboard Wi-Fi can disturb connected (GATT) BLE devices such as Renogy. Broadcast-only sensors (Ruuvi, Shelly) are unaffected. Fix: a USB Bluetooth adapter (about EUR 20, for example the TP-Link UB500-Plus).
- RuuviTag (Finnish), EUR 39.90. The standard battery is rated −20 to +70 °C ([ruuvi.com](https://ruuvi.com/products/ruuvitag/)).
- RuuviTag Pro, EUR 49.90, −40 to +85 °C, IP67, 12–24 months of battery, range 5–20 m indoors ([ruuvi.com](https://ruuvi.com/ruuvitag-pro/)).
- RuuviTag with an external probe, EUR 75.90, 1 m probe, dry use only, cable −20 to +80 °C ([ruuvi.com](https://ruuvi.com/products/ruuvitag-external-temperature-sensor/)). Plugin support is assumed because the data format is the same. It is not confirmed.
- Shelly BLU H&T, about EUR 17.90, −20 to +60 °C, about 3 years on a CR2032 ([Shelly](https://us.shelly.com/blogs/documentation/shelly-blu-h-t)).
- Xiaomi LYWSD03MMC: 0 to +60 °C only. Not for the engine room.
- Victron Smart Battery Sense (EUR 42.13 at SVB): no Signal K class found. Skip it.

## Wired

- DS18B20 (−55 to +125 °C). Many sensors share one 3-wire cable, and runs of 30–40 m are fine. The MacArthur HAT has a dedicated 1-Wire connector on GPIO19 with a built-in 1.6 kΩ pull-up ([MacArthur HAT 1-Wire](https://macarthur-hat-documentation.readthedocs.io/en/latest/1w.html)). One forum report describes occasional spikes ([OpenMarine](https://forum.openmarine.net/archive/index.php?thread-5663.html)). On a bare Pi, use GPIO4 with a 4.7 kΩ pull-up and set it up in OpenPlotter's GPIO app ([OpenPlotter 1-Wire](https://openplotter.readthedocs.io/latest/gpio/1w.html)).
- SeaTalk NG thermometer Yacht Devices YDTC-13R, EUR 162.36 at SVB ([SVB](https://svb24.com/en/yacht-devices-seatalkng-thermometer.html)). It works, and it is expensive next to a DS18B20.
- Exhaust: Yacht Devices YDGS-01 thermocouple (0–800 °C, NMEA 2000), about EUR 189 ([toprik.com](https://toprik.com)). A DIY type K with a MAX31855 or MAX31856 is possible, but the HAT's SPI is used by its NMEA 2000 interface and there is no ready OpenPlotter support.
- Practical exhaust approach: strap a DS18B20 to the outside of the wet exhaust hose after the water injection point. Normal temperature there is about 40–50 °C, so alarm at about 60–70 °C ([Practical Boat Owner](https://www.pbo.co.uk/expert-advice/boat-exhaust-temperature-alarm-how-to-fit-one-to-your-boat-75952)). This catches a raw-water failure with no drilling.

## Batteries

`bt-sensors-plugin-sk`'s Renogy class publishes cell temperatures to `electrical.batteries.{id}.cellN.temperature`. That path is GATT, so the Wi-Fi caveat applies. Test it against the actual batteries in spring. The SmartShunt's auxiliary input measures the starter battery, so it is not available for temperature. An optional RuuviTag can read battery-compartment air as an independent broadcast.

## Per location

| Location | Approach |
| --- | --- |
| Batteries | Renogy internal temperature over BLE; optional RuuviTag for compartment air |
| Fridge | RuuviTag with an external probe (cable through the door seal), or a tag inside |
| Cabin / outside air | RuuviTag |
| Engine room air | Wired DS18B20 (foil-backed insulation may block BLE) |
| Exhaust hose after injection | Wired DS18B20 strapped on, or YDGS-01 |
| Alternator | Wired DS18B20 strapped on |
| Sea water | Through-hull or skin probe, to be decided; not wireless |

## Before the E1 insulation closes (spring 2027)

Pull a 3-wire 1-Wire cable from the Pi and HAT location into the engine room, with spare cores or a junction point, plus leads to the exhaust hose and the alternator. Sensors can be added later.

## Alarms

All readings go into Signal K and the local alarm engine, with configurable thresholds and no cloud dependency. Add a sensor-stale alarm for wireless sensors that stop reporting, and treat a wired sensor fault or disconnect as an alarm too.

## Winter bench test (Pi 4 only)

1. RuuviTag plus `bt-sensors-plugin-sk`: data reaches Signal K, then a threshold alarm reaches the phone via ntfy.
2. DS18B20 on GPIO4 with 4.7 kΩ: heat it in warm water to test the threshold alarm, and unplug it to test the fault alarm.
3. Optional: Renogy cell temperature over BLE if a battery is available.

Minimal test kit: one RuuviTag (EUR 39.90) and one DS18B20 (about EUR 16.90), about EUR 57.

## Parts reference

Prices are in EUR, including VAT where known, checked 2026-12-10.

| Part | Price | Link |
| --- | --- | --- |
| RuuviTag | 39.90 | [ruuvi.com](https://ruuvi.com/products/ruuvitag/) |
| RuuviTag Pro | 49.90 | [ruuvi.com](https://ruuvi.com/ruuvitag-pro/) |
| RuuviTag external probe | 75.90 | [ruuvi.com](https://ruuvi.com/products/ruuvitag-external-temperature-sensor/) |
| Shelly BLU H&T | ~17.90 | [shelly.com](https://www.shelly.com/products/shelly-blu-h-t-black) |
| DS18B20 waterproof 1 m | 16.90 | [esoft.fi](https://www.esoft.fi/tuote/tuotekategoriat/verkkovirta-ja-automaatio/verkkovirran-hallinta/dallas-ds18b20-temperature-sensor-55c-125c-waterproof-1m-cab/) |
| Yacht Devices YDTC-13R | 162.36 | [SVB](https://svb24.com/en/yacht-devices-seatalkng-thermometer.html) |
| Yacht Devices YDGS-01R | ~189 | [toprik.com](https://toprik.com) |
| USB Bluetooth adapter (TP-Link UB500-Plus) | ~20 | — |
