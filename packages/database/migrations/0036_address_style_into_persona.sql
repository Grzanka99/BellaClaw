-- The address style setting is gone; its text moves into the persona so the prompt stays as it was.
-- A saved persona gets the old "Use <address style>." sentence, with the old default style when none is saved.
UPDATE `user_configs` SET
  `value` = `value` || ' Use ' || COALESCE(
    (SELECT `style`.`value` FROM `user_configs` AS `style`
      WHERE `style`.`ownerKey` = `user_configs`.`ownerKey`
        AND `style`.`key` = 'ai.instructions.addressStyle'
        AND trim(`style`.`value`) != ''),
    'informal but respectful address (per "ty", not "pan/pani")'
  ) || '.',
  `updatedAt` = CAST(unixepoch('subsec') * 1000 AS INTEGER)
WHERE `key` = 'ai.instructions.persona';--> statement-breakpoint
-- Without a saved persona the address style held the persona the user asked for, so it becomes the persona.
INSERT INTO `user_configs` (`ownerKey`, `key`, `value`, `createdAt`, `updatedAt`)
SELECT `ownerKey`, 'ai.instructions.persona', `value`, `createdAt`, `updatedAt` FROM `user_configs`
WHERE `key` = 'ai.instructions.addressStyle'
  AND trim(`value`) != ''
  AND `ownerKey` NOT IN (SELECT `ownerKey` FROM `user_configs` WHERE `key` = 'ai.instructions.persona');--> statement-breakpoint
DELETE FROM `user_configs` WHERE `key` = 'ai.instructions.addressStyle';
