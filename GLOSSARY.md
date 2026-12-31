# Car Log

A personal and family app for tracking the running costs of vehicles: fuel and charging, other expenses, and when servicing is due.

## People and access

**User**:
A person who uses the app. Each **User** owns their own **Vehicles** and cannot see anyone else's.
_Avoid_: Account, member, customer

**Admin**:
A **User** who also manages other **Users**: approving, rejecting, creating, disabling, permanently deleting **Disabled** ones and changing **Roles**. The app always keeps at least one **Active** **Admin** who has set their own password; one an **Admin** created who has not set it yet does not count. An **Admin** cannot set or reset anyone's password; **Users** do that themselves by email. A **User** an **Admin** creates gets an email saying so, with a link to set their password that is valid for longer than one from "Zabudnuté heslo" (see ADR 0002). An **Admin** cannot see other **Users'** **Vehicles** or records. The first **User** ever registered becomes an **Admin**.
_Avoid_: Superuser, owner

**Role**:
The level of access a **User** has: **User** or **Admin**.

**Registration**:
How a new person becomes a **User** on their own: they verify their email, then choose a username and password, then wait for **Approval**. **Registration** can be turned off for the whole app.
_Avoid_: Sign-up

**Approval**:
An **Admin** accepting a newly registered **User**. Until approved, the **User** is **Pending**. The first **User** ever registered needs no **Approval**.

**Pending**:
The state of a **User** who has verified their email but has not yet been approved. They have none of what **Active** allows.

**Active**:
The state of a **User** who can use the app. Only an **Active** **User** can log in or set a new password by email.

**Disabled**:
The state of a **User** an **Admin** has turned off. They have none of what **Active** allows, but their data is kept.
_Avoid_: Blocked, banned, deleted

**Profile**:
Where a **User** changes their own password, email and username. Both a new password and a new email need the current password. A new password logs the **User** out everywhere else. A new email takes effect only once the **User** uses the link sent to it; the current address is told which address was asked for, and a new password cancels the change while it waits. A new email that takes effect cancels every unused password link the **User** was sent before. It is also where the **User** runs an **Export** and an **Import**.

## Vehicles

**Vehicle**:
A car, motorbike or other vehicle owned by exactly one **User**. It has one profile picture and one or more **Fuels**.
_Avoid_: Car, auto

**Fuel**:
One kind of energy a **Vehicle** can use, from a fixed list, each with a fixed unit: Petrol (L), Diesel (L), LPG (L), CNG (kg), Electricity (kWh), Hydrogen (kg). A **Fuel** cannot be removed from a **Vehicle** while its **Refuelings** use it.
_Avoid_: Fuel type, energy type

**Backup**:
A file holding a **User's** **Vehicles**, with their pictures, **Categories**, **Refuelings** and **Expenses**, in one versioned format (docs/backup-format.md). An **Export** writes one; an **Import** reads one.
_Avoid_: Dump, archive

**Export**:
Saving all of a **User's** **Vehicles**, with their pictures, **Categories** (with their **Service intervals**), **Refuelings** and **Expenses**, into a **Backup** from which an **Import** can restore them in full.
_Avoid_: Download, dump

**Import**:
Bringing a **User's** **Vehicles**, with their pictures, **Categories**, **Refuelings** and **Expenses**, in from a **Backup**. It only adds new **Vehicles**, and either everything is imported or nothing is.
_Avoid_: Migration, sync, restore

**Odometer reading**:
The total distance on a **Vehicle**, in km, when a record was made. Across all of a **Vehicle's** **Refuelings** and **Expenses**, a later record never has a lower reading.
_Avoid_: Mileage, km state

## Refueling

**Refueling**:
One time a **Fuel** was added to a **Vehicle**, including charging with electricity. It has the amount added, the total cost and an **Odometer reading**. Only one **Refueling** per **Vehicle**, **Fuel** and date and time.
_Avoid_: Fill-up, charging, charge, tanking, fuel expense

**Location**:
The place where a **Refueling** happened, as a point on a map. A **Refueling** may have none. A new **Refueling** starts at the device's current position when the **User** allows it; the **User** can place, move or remove it by hand at any time, and editing a **Refueling** never changes its **Location** on its own.
_Avoid_: GPS, position, coordinates, place

**Full tank**:
A mark on a **Refueling** meaning the tank was filled up completely, or the battery was charged to its usual target level. **Consumption** is measured only between two **Full tank** **Refuelings**.

**Missed refueling**:
A mark on a **Refueling** saying at least one earlier **Refueling** was not recorded. **Consumption** is not measured across it.

**Unit price**:
The cost of one unit of **Fuel** on a **Refueling**, worked out as the total cost divided by the amount.
_Avoid_: Price per liter

**Consumption**:
How much of one **Fuel** a **Vehicle** used per 100 km. For a **Vehicle** with more than one **Fuel** it is only an estimate.
_Avoid_: Fuel economy, efficiency, mileage

**Stretch**:
The distance between two **Full tank** **Refuelings** of the same **Vehicle** and **Fuel**, over which **Consumption** is measured. A **Missed refueling** on the **Refueling** that ends it, or on one inside it, voids it. A **Stretch** belongs to the date of the **Refueling** that ends it.
_Avoid_: Interval, segment

**Cost per 100 km**:
What a **Vehicle** cost to run per 100 km, counting all of its **Fuels**. Over a period, it is the cost of the period's **Refuelings** divided by the km driven, which run from the **Odometer reading** of the last **Refueling** before the period (or of its first one, when there is none before) to that of its last one. A **Refueling** pays for the km driven since the one before it, so **Expense** readings do not count towards the km, and a **Refueling** made at the reading the km start from is left out. **Expense** prices are not part of it.

## Expenses and servicing

**Expense**:
A cost for a **Vehicle** other than a **Refueling**, such as insurance, tyres or a repair. It has one **Category**, a price and, optionally, a description and an **Odometer reading**.
_Avoid_: Cost, payment

**Category**:
A group for **Expenses**, defined by the **User** separately for each **Vehicle**. A new **Vehicle** has no **Categories**. No two **Categories** of a **Vehicle** share a name, whatever its letter case. A **Category** can be renamed at any time, but only deleted when it has no **Expenses**.
_Avoid_: Expense type, tag

**Service interval**:
How often a **Category** should be recorded again, given as a distance, a length of time, or both. Whichever runs out first counts. The time part is given in months and counts from the latest **Expense** in that **Category**; while it has none, it counts from the start of the **Vehicle's** first registration date, if known. The distance part counts from the latest **Expense** in the **Category** that has an **Odometer reading**, or from 0 km while none has, up to the **Vehicle's** highest reading of any kind. Every **Expense** in a **Category** with a distance part needs an **Odometer reading**.
_Avoid_: Maintenance schedule, reminder

**Service status**:
Where a **Category** with a **Service interval** stands: **OK**, **Due soon**, **Overdue** or **Never recorded**. Every status except **OK** means the **Category** needs attention.

**Due soon**:
A **Service interval** that will run out within 1 000 km or 30 days.

**Overdue**:
A **Service interval** that has already run out. It is **Overdue** from the moment the due reading or the due date and time is reached, not only once it has been passed: every 15 000 km from 40 000 km is **Overdue** at 55 000 km.

**Never recorded**:
A **Category** with a **Service interval** of which no part can be measured yet: the distance part because the **Vehicle** has no reading of any kind, and the time part because the **Category** has no **Expenses** and the **Vehicle's** first registration date is not known.
