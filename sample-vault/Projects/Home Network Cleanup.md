---
description: "Tidy the home network: fixed addresses, a guest network and a written inventory."
date: 2026-10-28
tags:
  - tech/network
  - project
  - home/diy
---

# Home Network Cleanup

The network grew by accident. The cleanup gives every device a fixed address range, a separate guest network and one page that says what is plugged in where.

```bash
# check which hosts answer on the local range
nmap -sn 192.168.10.0/24
# print the lease table of the router (placeholder address)
curl -s http://router.example.com/leases
```

> [!warning] Change one thing at a time
> A wrong subnet mask on the router locks everything out, including the laptop used to fix it. Keep a cable and a note of the old settings.

Steps are tracked in [[Weekly Review]]. The shortcuts I keep forgetting are in [[Shortcuts Cheatsheet]], and the old plan I am leaving is in [[Old Phone Plan]]. Maintenance reminders such as firmware updates live in [[Home Maintenance]].
