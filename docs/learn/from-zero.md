# Learn from zero

You don't need to know electronics to start. This page explains the few ideas everything else rests on, using the same project as the walk-through: an alarm that beeps when a plant's soil is too dry.

## What is a circuit?

A **circuit** is a loop that electricity can flow around. A battery pushes. Something in the loop uses the energy: a lamp lights, a buzzer sounds. If the loop is broken, nothing flows.

Three words you'll see constantly:

| Word | What it is | A picture to hold |
|---|---|---|
| **Voltage** (volts, V) | The push | water pressure |
| **Current** (amps, A) | How much is flowing | how much water moves per second |
| **Resistance** (ohms, Ω) | How hard it is to flow | a narrow pipe |

They are linked by Ohm's law: **V = I × R**. A 5 V supply across a 220 Ω resistor passes about 23 mA (5 ÷ 220).

## Why a resistor in front of an LED?

An **LED** (light-emitting diode) lets almost any current through once it is "on". Without something to limit it, it takes too much and burns out. A **resistor** in series limits the current. That's why the soil alarm has a 220 Ω resistor between the Arduino pin and the LED. Also, LEDs only work one way round: the longer leg goes towards the positive side.

## What is a microcontroller?

A **microcontroller** is a tiny computer on one chip, with pins that can be switched on and off, or read. An **Arduino Uno** is a microcontroller (the ATmega328P) on a board that adds a USB connection, a power regulator and sockets to plug wires into.

Your program (the **firmware**) runs on it forever, doing something like:

```
read the soil sensor
if it has been dry for three seconds: light the LED and sound the buzzer
```

A pin is either an **output** (the chip pushes it high or low, like a switch it controls) or an **input** (the chip reads whether it is high or low, or measures a voltage).

## Digital and analogue

**Digital** means two states: high (about 5 V on an Uno) or low (0 V). An LED pin is digital. **Analogue** means a whole range of voltages. The soil probe gives a voltage that rises as the soil gets drier, and the Arduino measures it as a number from 0 to 1023.

## What the files in MEKNOVIA are

| File | Plain-language meaning |
|---|---|
| **README.md** | The explanation: what it is, what you need, how it works, what could go wrong |
| **Parts list** | Everything to buy, with quantities and prices |
| **Circuit** | Which pin connects to which part |
| **3D assembly** | How it all fits in a case |
| **Firmware** | The program on the chip |
| **Build plan** | The steps, in order, to make it |
| **Test plan** | How you'll know it works |

## How you know it works

Three different things are easy to confuse:

1. **It compiles.** The program is valid. (A green build.)
2. **It runs in a simulator.** The program does what you expected in a pretend chip.
3. **It works on the real thing.** You built it, powered it and measured it.

Only the third is "it works". MEKNOVIA labels each so you always know which one you have. A beginner's most common mistake is believing the first two mean the third.

## Safety, first

Start with **low voltage** projects: batteries and USB power, 5 V or less. Don't build anything powered from the wall until you've learnt a lot more, and then use ready-made, certified power adapters. Never short a battery. Wear eye protection when soldering. Read [Safety](../guides/safety.md).

## Your next step

Do [Your first project](../getting-started/first-project.md) on screen. Then follow [the path](path.md).
