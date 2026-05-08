const WebSocket = require("ws");

const ws = new WebSocket("ws://127.0.0.1:3001");
const echo = `ready-check-${Date.now()}`;
const timer = setTimeout(() => {
  console.error("Timed out waiting for send_group_msg response");
  ws.close();
  process.exitCode = 1;
}, 10000);

ws.on("open", () => {
  ws.send(
    JSON.stringify({
      action: "send_group_msg",
      params: {
        group_id: 708694591,
        message: [
          {
            type: "text",
            data: {
              text: "女仆已就绪。之后在本群 @ 我时，女仆会恭敬回应。",
            },
          },
        ],
      },
      echo,
    })
  );
});

ws.on("message", (raw) => {
  const data = JSON.parse(raw.toString());
  if (data.echo !== echo) return;
  clearTimeout(timer);
  console.log(JSON.stringify(data, null, 2));
  ws.close();
});
