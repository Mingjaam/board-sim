#!/bin/bash
# Fetch the current guest agent from the simulator and run it. The agent is
# kept on the host so it can change without rebuilding OS images.
HOST=http://10.0.2.2:8088
for i in $(seq 1 30); do
  curl -fsS --max-time 5 "$HOST/guest/agent.py" -o /run/boardsim-agent.py && exec python3 -u /run/boardsim-agent.py
  sleep 4
done
exit 1
