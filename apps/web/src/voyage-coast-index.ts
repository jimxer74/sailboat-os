// © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright
// Modified land extract. See scripts/voyage-ionian.mjs and docs/voyage-demo.md.
export const regions = [
  { ...{"name":"Ionian","west":14,"south":35,"east":24,"north":41.5}, chunks: [
    { ...{"west":12.99933,"south":34.9995,"east":25.00067,"north":42.0005}, load: () => import("./voyage-ionian-land") }
  ] },
  { ...{"name":"Baltic","west":9,"south":53,"east":31,"north":66.5}, chunks: [
    { ...{"west":7.99892,"south":51.9995,"east":11.00112,"north":64.0005}, load: () => import("./voyage-coasts/baltic-0") },
    { ...{"west":9.00001,"south":51.9995,"east":12.00116,"north":64.93372}, load: () => import("./voyage-coasts/baltic-1") },
    { ...{"west":10.2079,"south":51.9995,"east":13.00096,"north":65.22348}, load: () => import("./voyage-coasts/baltic-2") },
    { ...{"west":11.00003,"south":57.9995,"east":13.00116,"north":65.0005}, load: () => import("./voyage-coasts/baltic-3") },
    { ...{"west":11.00028,"south":51.9995,"east":14.00121,"north":66.51537}, load: () => import("./voyage-coasts/baltic-4") },
    { ...{"west":12.00002,"south":51.9995,"east":17.00086,"north":67.0005}, load: () => import("./voyage-coasts/baltic-5") },
    { ...{"west":15.00451,"south":51.9995,"east":18.00086,"north":67.0005}, load: () => import("./voyage-coasts/baltic-6") },
    { ...{"west":16.18698,"south":51.9995,"east":20.00086,"north":67.0005}, load: () => import("./voyage-coasts/baltic-7") },
    { ...{"west":18.00056,"south":58.93887,"east":19.00972,"north":59.70964}, load: () => import("./voyage-coasts/baltic-8") },
    { ...{"west":18.00059,"south":51.9995,"east":21.00086,"north":67.0005}, load: () => import("./voyage-coasts/baltic-9") },
    { ...{"west":19.00098,"south":51.9995,"east":22.00091,"north":67.0005}, load: () => import("./voyage-coasts/baltic-10") },
    { ...{"west":20.00013,"south":60.01998,"east":21.01936,"north":60.48993}, load: () => import("./voyage-coasts/baltic-11") },
    { ...{"west":20.00476,"south":51.9995,"east":23.00096,"north":67.0005}, load: () => import("./voyage-coasts/baltic-12") },
    { ...{"west":21,"south":60.10788,"east":23.00102,"north":61.0005}, load: () => import("./voyage-coasts/baltic-13") },
    { ...{"west":21.00018,"south":60.82713,"east":23.00112,"north":63.90563}, load: () => import("./voyage-coasts/baltic-14") },
    { ...{"west":21.0005,"south":51.9995,"east":24.00102,"north":67.0005}, load: () => import("./voyage-coasts/baltic-15") },
    { ...{"west":22.00008,"south":51.9995,"east":25.00099,"north":67.0005}, load: () => import("./voyage-coasts/baltic-16") },
    { ...{"west":23.00006,"south":59.83245,"east":25.00121,"north":66.0005}, load: () => import("./voyage-coasts/baltic-17") },
    { ...{"west":23.00069,"south":51.9995,"east":27.00121,"north":67.0005}, load: () => import("./voyage-coasts/baltic-18") },
    { ...{"west":25.00005,"south":51.9995,"east":32.00125,"north":67.0005}, load: () => import("./voyage-coasts/baltic-19") }
  ] },
  { ...{"name":"Eastern Atlantic","west":-27.5,"south":14,"east":-5,"north":44}, chunks: [
    { ...{"west":-27.37945,"south":12.9995,"east":-3.99931,"north":43.79042}, load: () => import("./voyage-coasts/atlantic-0") }
  ] }
];
