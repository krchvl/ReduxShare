import { renderAnswerTrigger } from "../ui/answerMenu";

const host = document.createElement("div");
renderAnswerTrigger(host.attachShadow({ mode: "open" }));
host.style.cssText = "position:absolute;left:0;top:0;margin:0";
document.body.append(host);
