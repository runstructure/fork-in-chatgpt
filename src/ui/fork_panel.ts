import { App } from "@modelcontextprotocol/ext-apps";
import "@openai/mcp-extensions/app/styles.css";
import "./cards.css";
import { mountForkPanel } from "./fork_panel_view.ts";

const app = new App(
  { name: "Structure Fork Receipt", version: "0.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);
const panel = mountForkPanel(app, document.querySelector<HTMLElement>("#fork-panel")!);
app.ontoolinput = panel.receiveInput;
app.ontoolresult = panel.receiveResult;
app.ontoolcancelled = panel.receiveCancellation;
void app.connect().then(panel.connectionReady, panel.connectionFailed);
