const icons={
 Log:'M6 22V9M6 17h5a6 6 0 0 0 6-6M6 9a3.5 3.5 0 1 1 0-7 3.5 3.5 0 1 1 0 7M17 11a3.5 3.5 0 1 1 0-7 3.5 3.5 0 1 1 0 7',
 abort:'M5 5l14 14M19 5 5 19',
 folder:'M2 5h7l3 3h10v12H2Z',
 search:'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 15l6 7',
 copy:'M9 8h12v13H9zM15 5V2H3v13h3',
 Clone:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9h.6M14.4 9h.6M9 15h.6M14.4 15h.6',
 Merge:'M6 21v-4c0-4 6-4 6-9V3m6 18v-4c0-4-6-4-6-9M8.5 6.5 12 3l3.5 3.5',
 Rollback:'M9 3 3 9l6 6M3 9h11a6 6 0 0 1 0 12H8',
 Pull:'M20 4 5 19M5 7v12h12',
 Commit:'M2 12h6m8 0h6M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 Push:'M4 20 19 5M7 5h12v12',
 repo:'M6 20a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0 0 4h13m-2-4v4M9 19v3',
 branch:'M6 8a3 3 0 1 0 0-6 3 3 0 1 0 0 6M6 22a3 3 0 1 0 0-6 3 3 0 1 0 0 6M6 8v8m0 0c0-5 12 0 12-8M18 8a3 3 0 1 0 0-6 3 3 0 1 0 0 6',
 cloud:'M6 18a5 5 0 1 1 .5-10A7 7 0 0 1 20 11a4 4 0 0 1-1 7Z',
 tag:'M3 3h8l10 10-8 8L3 11ZM7 7h1',
 add:'M12 3v18M3 12h18',
 detach:'M4 20l5-5m6-6 5-5M4 12l8 8M12 4l8 8M9 7l-2-2m10 14-2-2',
 trash:'M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7',
 Fetch:'M21 4v6h-6m6 0a9 9 0 0 0-16-4M3 20v-6h6m-6 0a9 9 0 0 0 16 4',
};

export function gitIcon(name){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',icons[name]);svg.append(path);return svg;
}
