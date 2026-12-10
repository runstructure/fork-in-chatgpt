import { App } from "@modelcontextprotocol/ext-apps";
import "@openai/mcp-extensions/app/styles.css";
import "./cards.css";
import { mountUpdateCard } from "./update_card_view.ts";

const app = new App(
  { name: "Structure Upstream Update", version: "0.1.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);
const panel = mountUpdateCard(app, document.querySelector<HTMLElement>("#update-card")!);
app.ontoolinput = panel.receiveInput;
app.ontoolresult = panel.receiveResult;
app.ontoolcancelled = panel.receiveCancellation;
void app.connect().then(panel.connectionReady, panel.connectionFailed);
