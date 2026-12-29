# Issues

Small bugs and annoyances to fix later. Write one line per issue, add
detail underneath if needed. Tick it off (or delete it) in the commit that
fixes it. Bigger features go in `ROADMAP.md`.

¤¤

## Open
- Notes in the recipes should be put in the step where it is relevant. A note at the very end mentioning how it differs if you use a different type of bean should be put whete the bean is used not at the very end. Preservation notes can be put at the end.
- Chapter should be used for the "components" of recipes that can be made sepeartely. Not just steps. So for a pie this could be "crust, filling, topping, combine" so that you can see the different chapters or buy/not buy certain chapters. Also for component dishes it should be seperate so you can buy them seperate so for swedish meatballs with puree and roasted veg the meatballs, puree and veg should be 3 chapters so i can see the componenets and maybe choose to not buy the mash and buy frozen fries instead. Chapters are components that should be able to be turned off or replaced by other recipes or components.
- Per step images are supported by cooklang but not supported by this tool anywhere. I don't have any of these recipes anywhere (yet) but could be very usefull to add.
- On desktop the site stays quite centered in the middle. Looks OK. But could be useful to use more of the screen and not have the big black sides on a 16:9 monitor.
- Lets add to the cooklang skill that the user should be prompted in the chat if the recipe is very close to being vegan or vegetarian. If its only because of some ansjovis fillets in the sauce that makes it meat, and otherwise the whole dish is vegan, give them a suggestion to leave it out or replace to make it vegan. Same with if it's only because of a chicken stock cube, suggest that they replace it in the recipe with veg stock to make it vegetarian/vegan.
- Idea to add a "muliplayer" mode where i can invite guests to add recipes and ingredients to my plan and shopping cart and with their icon behind the items they added so you can see who did what?
- Put the chane photo also under the edit card.
- Put all the action buttons on a recipe (cook, save, edit, ...) in one row and only use the ... button if it were to spill onto the next rown and hide the items that won't fit under the ...
- Add an overview something to the shopping cart so you can quickly see what recipes and servings you are shopping for. Handy with big lists.
- Narrow the Google Drive access. The site and the connector ask for access to the whole Drive, while they only need the recipe folder. Look into a narrower scope (or a separate Google account that only holds the recipe folder) without breaking files made by the Cooklang app and the desktop folder.
- Signing in is slow, and it happens often. Two parts:
  - The sign-in itself: the page starts asking the Worker for the new pass before it is there, and Cloudflare KV can remember "not there yet" for up to a minute (likely cause, not measured yet). Hand the pass over another way.
  - Opening or refreshing the site signed in: the avatar at the top spins for 1 to 2 seconds, and editing waits, while the whole Drive folder is read. Keep the last file list on the device, show everything at once and check Drive behind it.
  - Find out why it is needed often: a device should stay signed in.
- Some screens don't have a nice layout yet. Seen on 29 December 2026:
  - Plan on a computer: small cards with cut-off names, and most of the screen empty. The title does not line up with the top bar (see plan V2 in `ROADMAP.md`).
  - Shopping list and mise en place on a computer: one narrow column in the middle.
  - Shopping list: the By aisle / By recipe switch does not line up with the rest.
  - Recipe on a phone: Cook and the other buttons are below the first screen.

## Fixed
- When you change the servings in cook mode the screen flashes with an expanding animation.
- In cook mode's "all steps" view, going to the buttons at the bottom with the keyboard makes the page jump to another step.
- Sharing on a phone should also offer the QR code, to scan with a friend's phone.
- The change photo popup is just three buttons. Make it match the other popups, with an icon per button.
- Editor on a computer: the side rail covers part of Save and the close button.
- When checking off an item in the shopping list somethimes it gets lined out in place and sometimes moved to the bottom? Why the descrepency. I prefer the move to bottom everywhere. Or am i just wrong. Good to maybe add an animation and sound here? Because the item disappears so fast it is confusing sometimes.
- At the end of a recipe prompt the user to make changes to improve the recipe based on what they noticed during cooking with either the AI edit or manual.
- The timers crash when you close the tab or the page reloads. Is there a way to make the timers more reliable?
- Even i get confused sometimes between the edit file and the regular edit with claude. Make it just one edit and prompt the user on how to? So just the two options with AI with Claude and edit file with the editor.
- In the info screen of an item in the shopping basket. Add a link to the step in the recipe where it is used. Can be usefull in the store to see in the recipe how this ingredient will be used.
- pieterthys1@gmail.com tried to log into the site with my permission and he should be given access to my google drive folder. But he got blocked "only the owner of the recipes can."
- Add a way to quickly undo an "add to shoppping list" as i often do this by mistake or do the servings wrong, etc. Maybe change the button to an "undo" version of the basket if it is already in the basket??? You'll never add it twice, just change servings?
- In recipe page's don't make the ingredients and tools a seperate scrollable box, just let the list be longer than the recipe text.
- When clicking things on mobile for a brief second a light blue highlight shows the "hitbox" of what was clicked.
