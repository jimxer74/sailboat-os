import "./styles.css";
import { mountControls } from "./controls.js";
import { linkOver } from "./link.js";

// The app puts the name of its channel in the address. Without one there is nothing to control.
mountControls(document, linkOver(location.hash.slice(1) || "sailboat-none", "controls"));
