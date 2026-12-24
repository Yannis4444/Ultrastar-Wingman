---
title: Set up the player selector
description: Flash the ESP32 karaoke box from your browser, connect it to your Wi-Fi and Ultrastar Wingman, map its RFID readers, and update its firmware later.
---

# Set up the player selector

Ultrastar Wingman sets up the player selector from the browser: a wizard flashes
the ESP32 over USB, puts it on your Wi-Fi, and maps its readers to microphone
colors. You do this once per box.

Who can do this: administrators.
{ .who }

## Before you start

- The box from [Build the RFID box](build.md), wired.
- A USB cable from the board to the karaoke PC.
- A browser on that PC that supports Web Serial, which lets a page use the USB
  port. Not every browser does.
- The name and password of a 2.4 GHz Wi-Fi network that reaches Wingman. The
  ESP32 does not see 5 GHz networks.

Open Wingman on the karaoke PC at `http://localhost:8080`, with your own port if
you changed it. A browser gives a page access to the USB port only at
`localhost` or over `https`. The address your phones use does not work here.

## Run the wizard

Open **User** > **Player selector** and click :wingman-plus: **Set up a
device**. The wizard has six steps:

1. **Build**: compare your wiring with the pin table. **Open the build guide**
   leads to [Build the RFID box](build.md).
2. **Flash**: click **Connect and flash** and pick the board's port. If the
   board already runs the firmware, click **Skip flashing** and pick its port.
3. **Configure**: name the box, enter the Wi-Fi network and its password, check
   **Wingman address**, and click **Send to the device**.
4. **Connect**: wait until the box reaches Wingman. This takes a few seconds.
5. **Discover**: put a card on each reader in the order of your slots, then
   press every button once.
6. **Map**: check what each reader and button does, and click **Save**.

**Wingman address** has to be the address your phones use, such as
`http://192.168.0.5:8080`. The box cannot reach `localhost`.

The wizard proposes the mapping from what you did in **Discover**:

- If one reader saw a card, it becomes **Everybody in turn**.
- If several did, they get your microphone colors in the order the cards landed.
- The first three buttons become **Start the song**, **Clear the slots**, and
  **Cancel the selection**.

Next, [say whose card is whose](cards.md).

## If a step fails

| What happens | What to do |
|---|---|
| **Flash** asks you to open another address | Open the `localhost` address it shows, on the karaoke PC. If you are there already, your browser has no Web Serial. Use another one |
| *Could not talk to the board.* | Hold the BOOT button on the board while you click **Connect and flash**, then let go |
| *This board reports ...* | The board has a different chip. Use one with an ESP32-WROOM-32 |
| *This Wingman carries no firmware image.* | Install a Wingman release that has one. A board that already runs the firmware can skip the step |
| *The device did not answer over USB.* | Unplug the board, plug it back in, and connect again |
| **Connect** hears nothing for a minute | Work through the list below, then click **Try again** |
| **Discover** says a reader answers with garbage | See [Before you buy readers](build.md#before-you-buy-readers), or set that reader to **Not used** |
| *Two readers have the same color.* | Give one of them another color |

If the box does not reach Wingman, check these:

- The Wi-Fi password is spelled exactly.
- The Wingman address opens on a phone in the same Wi-Fi.
- The [firewall on the karaoke PC](../help/index.md) lets other devices in on
  Wingman's port.

To correct the password or the address, go back to **Configure** and send the
settings again.

## Update the firmware

Open **User** > **Player selector** and click the box. The page says when an
update is available.

![The device page, with the lines saying what the box runs above the Update firmware, Update over Wi-Fi, and Change Wi-Fi or server buttons](../assets/screenshots/selector/selector-device.png){ width="320" loading=lazy }
/// caption
What the box runs, and what Wingman has for it.
///

**Over Wi-Fi.** While the box is online, click **Update over Wi-Fi**. The box
fetches the firmware, installs it, and restarts.

**Over the cable.** Use this if the update over Wi-Fi fails or is not offered.

1. Open the page at `localhost` on the karaoke PC and plug the box in.
2. Click **Update firmware**, then **Connect and flash**.
3. Under **Configure**, enter the Wi-Fi network and its password again, check the
   address, and click **Send to the device**.

You are done when **Connect** says the box reached Wingman. Its name, mapping,
and cards stay.

## Change it later

- **Another color or button action**: change it on the device page and save.
- **Another Wi-Fi or address**: click **Change Wi-Fi or server** on the device
  page. This needs the cable and the `localhost` page.
- **A second box**: click :wingman-plus: **Set up a device** again. It always
  adds a new box, and two boxes cannot share a microphone color.
- **A box you no longer use**: click **Delete device** on its page. The box stops
  working until you set it up again. The cards stay.
