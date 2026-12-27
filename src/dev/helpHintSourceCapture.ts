import { getAnswerTriggerMarkup } from "../ui/answerMenu";

const host = document.createElement("div");
host.attachShadow({ mode: "open" }).innerHTML = getAnswerTriggerMarkup();
host.style.cssText = "position:absolute;left:0;top:0;margin:0";
document.body.append(host);
