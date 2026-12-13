'use strict';

// GOG 1.4 looks these up in the client or assembles them at runtime.
// Retain the exact source spelling and whitespace, including distinct case variants.
// The exporter and builder merge these with the stock, INI and script keys.
module.exports = {
    preplayui: [
        'CAMPAIGN', 'SKIRMISH', 'Back', 'Pause', 'Delay Commands', 'Move Camera To Last Action',
        'Move Camera To Main Safehouse', 'Cycle keyboard layout', 'PLAYER', 'NO CPU', 'CPU-weak',
        'CPU-local', 'CPU-normal', 'CPU-hard', 'Weak Computer', 'Local Computer',
        'Normal Computer', 'Hard Computer', 'Favor Gunman', 'Fastest Death', 'Resigned Games',
        'Resources Lost', 'GAME EXPERIENCE MAY CHANGE DURING ONLINE PLAY', 'Server Chat:',
        'Global Chat', "You can't ignore yourself!", 'You are now ignoring %s',
        'You are now no longer ignoring %s', 'Your Serial-Key has not been validated.',
        'Not enough room for you on the selected map!', 'You do not have the selected map!',
        'KICK PLAYER', '%d players online - %d servers', 'Server full!', 'Wrong version!',
        'Wrong password!', 'Server added to Gamespy listing',
        'Ensure that port 2302 and 6073 are open', 'Server no longer listed: %s', '**ERROR**',
        'Already joining a channel', 'Not Connected', 'Leaving for another room', 'Not connected',
        'Not in a channel', 'Disconnected by server : %s', '%s joined', '%s parted',
        '%s changed nick to %s', 'New game announced : %s, players : %d ',
        'New game announced : %s', 'ListingGames failed', 'Now talking in %s', 'Could not join %s',
        '%s stopped playing', '%s started playing', '%s stopped hosting', '%s started hosting',
        'Connection problems: Leaving in %d s...', '%s joined your game',
    ],
    ingameui: [
        'All', 'Allied', 'Are you sure you want to LEAVE this game?', '- Blessed! -', 'Time:',
        'Paused', 'Issue Commands', 'YOU LOST YOUR MAIN SAFEHOUSE!',
    ],
    bossname: [
        'Mario', 'Sonny', 'Romano', 'Angelo', 'MARIO', 'SONNY', 'ROMANO', 'ANGELO', '[M]', '[S]',
        '[R]', '[A]',
    ],
    mapdescription: [
        'MAP MISSING', 'CUSTOM',
    ],
    // The trade and reward scripts append "s" to the UI names of special units.
    // The two lookups use different categories even for the same unit.
    charactertype: [
        'Infiltrators', 'Store Managers',
    ],
    ressourcetype: [
        'Store Manager', 'Store Managers',
    ],
    helptext: [
        'Enable recruitment of %s', 'Housing', 'Your units are allready blessed!',
        'Your unit is allready blessed!', 'Make part of group',
    ],
    onscreenmessage: [
        'YOU FOUND AN EMPTY CRATE!', 'YOU STOLE $%d!', 'YOU STOLE %d %s OF %s!',
        'YOU STOLE 1 BULLET!', 'YOU STOLE 1 DUMDUM BULLET!', 'YOU STOLE 1 EXPLOSIVE BULLET!',
        'YOU STOLE 1 MEDKIT!', 'YOU STOLE 1 EXPLOSIVE!', 'YOU STOLE %d BULLETS!',
        'YOU STOLE %d DUMDUM BULLETS!', 'YOU STOLE %d EXPLOSIVE BULLETS!', 'YOU STOLE %d MEDKITS!',
        'YOU STOLE %d EXPLOSIVES!', 'YOU FOUND NOTHING TO STEAL!',
        'NOT ENOUGH MONEY TO BLESS YOUR UNITS!', 'NOT ENOUGH MONEY TO BLESS ALL YOUR UNITS!',
        'YOUR MARRIAGE HAS BEEN CANCELLED!', 'Your wife is under attack!', 'Nothing to steal!!',
        'Your %s has been seduced!', "We can't control more super units!", 'Bounty paid: $%d!',
        'Vincenzo is dead! You are the Boss now!', 'GAME SAVED!', 'Enemy girlfriend killed!',
        '%s just killed himself!', '%s was killed by his own family!', '%s was killed by %s!',
        '%s was killed by the police!',
    ],
    internationaldialog: [
        "A child from %s's family was killed!", 'A child from an opposing family was killed!',
        '%s just got a young girl', '%s just got a young boy', '%s has just killed his uncle!',
        'An opposing player has just killed his uncle', '%s just died!', '%s has been engaged!',
        // Mission contacts returned by GetBossDescription and the open-door script.
        'The Black Mob', 'The Triads', 'The Columbian Mob', 'The Yakuza', 'The Jewish Mob',
        'The Russian Mob', 'Russian Mob', 'La Cosa Nostra',
    ],
    // npcboss/extort_misc builds keys from the action in _bossgraph.ini and
    // the front name of the selected factory or restaurant in text.lfm.
    missionshortdescription: [
        'Go extort the nearby %1',
    ],
    npcbossdialog: [
        'Restaurant',
        "Are you STUPID!? I told you ONCE what to do! Now go takeover the freakin' Distillery!",
        "Are you STUPID!? I told you ONCE what to do! Now go takeover the freakin' Garage!",
        "Are you STUPID!? I told you ONCE what to do! Now go takeover the freakin' Import/Export company!",
        "Are you STUPID!? I told you ONCE what to do! Now go extort the freakin' Restaurant!",
    ],
};
