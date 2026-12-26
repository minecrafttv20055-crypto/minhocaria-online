// Minhocaria Online — arsenal demonstrado no vídeo e esquemas de partida.
// kind: arc | homing | airstrike | bunker | hitscan | melee | place | animal | util
// damage = dano máximo no centro; radius = raio da explosão; push = empurrão;
// wind = quanto o vento afeta (0..1); fuse = usa temporizador 1..5;
// cluster = {n, weapon, spread?, speed?, fuse?} fragmentos liberados;
// fire/poison = efeito colateral. Dano conferido na AUDITORIA_ITENS_VIDEO.md §6.

const W = (id, name, kind, damage, radius, push, wind, cat, desc, extra = {}) =>
  ({ id, name, kind, damage, radius, push, wind, cat, desc, ...extra });

export const WEAPONS = {
  bazooka:      W('bazooka', 'Bazuca', 'arc', 45, 58, 1.0, 1.0, 'projéteis', 'Projétil em arco muito afetado pelo vento. Explode no contato.'),
  grenade:      W('grenade', 'Granada', 'arc', 45, 58, 1.0, 0.25, 'projéteis', 'Quica e explode no temporizador (1–5s).', { fuse: true, bounce: 0.55 }),
  cluster:      W('cluster', 'Bomba de fragmentação', 'arc', 30, 46, 0.9, 0.25, 'projéteis', 'Explode e espalha fragmentos explosivos.', { fuse: true, bounce: 0.5, cluster: { n: 5, weapon: 'clusterlet' } }),
  clusterlet:   W('clusterlet', 'Fragmento', 'arc', 22, 40, 0.9, 0.3, 'projéteis', 'Fragmento explosivo.', { bounce: 0.45 }),
  holy:         W('holy', 'Santa Granada', 'arc', 75, 95, 1.5, 0.2, 'explosivos', 'Explosão enorme com coro celestial. Temporizador 1–5s.', { fuse: true, bounce: 0.35 }),
  banana:       W('banana', 'Bomba de banana', 'arc', 55, 62, 1.15, 0.7, 'explosivos', 'Quica, explode e se divide em bananas explosivas. Segundo comando divide antes.', { fuse: true, bounce: 0.65, cluster: { n: 5, weapon: 'bananabit' } }),
  bananabit:    W('bananabit', 'Banana explosiva', 'arc', 48, 58, 1.15, 0.7, 'explosivos', 'Pedaço de banana explosiva.', { bounce: 0.6 }),
  superbanana:  W('superbanana', 'Super bomba banana', 'arc', 70, 66, 1.2, 0.7, 'explosivos', 'Segundo comando divide em 5 bombas de banana completas. Só no Minhocagem.', { fuse: true, bounce: 0.65, cluster: { n: 5, weapon: 'banana', spread: 0.8, speed: [100, 235], fuse: 1.3 }, second: true }),
  dynamite:     W('dynamite', 'Dinamite', 'place', 65, 72, 1.3, 0, 'explosivos', 'Colocada aos pés; explode em 5s. Corra no recuo.', { fuse: true }),
  mine:         W('mine', 'Mina', 'place', 45, 56, 1.1, 0, 'explosivos', 'Arma após 1s e explode quando alguém passa perto.'),
  homing:       W('homing', 'Míssil guiado', 'homing', 45, 58, 1.0, 0.5, 'projéteis', 'Toque no alvo para travar, dispare; corrige a trajetória em voo.'),
  airstrike:    W('airstrike', 'Ataque aéreo', 'airstrike', 38, 52, 1.0, 0.1, 'projéteis', 'Avião solta 5 bombas no ponto tocado. Teto bloqueia.'),
  bunker:       W('bunker', 'Destruidor de búnquer', 'bunker', 60, 70, 1.2, 0, 'projéteis', 'Míssil vertical que perfura o terreno até o esconderijo.'),
  vase:         W('vase', 'Vaso chinês explosivo', 'arc', 75, 64, 1.15, 0.4, 'explosivos', 'Fragmenta em cacos flamejantes de dano altíssimo. O item quebrado do Minhocagem.', { bounce: 0.3, cluster: { n: 8, weapon: 'vasebit', spread: 1.05, speed: [120, 305], fuse: 1.25 }, fire: true }),
  vasebit:      W('vasebit', 'Caco flamejante', 'arc', 58, 58, 1.1, 0.4, 'explosivos', 'Caco de vaso em chamas.', { bounce: 0.4, fire: true }),
  present:      W('present', 'Presente explosivo', 'arc', 90, 84, 1.4, 0.3, 'explosivos', 'Presente que explode com atraso. Dano altíssimo no centro.', { fuse: true, bounce: 0.4 }),
  battery:      W('battery', 'Bateria explosiva', 'arc', 58, 60, 1.15, 0.3, 'explosivos', 'Ricocheteia muito e solta arcos elétricos nos vizinhos. Forte e perigosa.', { fuse: true, bounce: 0.9, electric: true }),
  pie:          W('pie', 'Bazuca de torta', 'arc', 20, 48, 2.05, 0.5, 'projéteis', 'Torta na cara: pouco dano, empurrão enorme. Um disparo só.'),
  drone:        W('drone', 'Drone explosivo', 'animal', 50, 62, 1.1, 0.2, 'animais', 'Voe com as setas e detone com o segundo comando.', { fly: true, control: true }),
  punch:        W('punch', 'Super soco', 'melee', 32, 0, 2.2, 0, 'corpo a corpo', 'Soco que arremessa o adversário para cima.'),
  bat:          W('bat', 'Taco de beisebol', 'melee', 30, 0, 3.5, 0, 'corpo a corpo', 'Rebata a minhoca para longe. O arremesso é o principal. Home run!'),
  shotgun:      W('shotgun', 'Espingarda', 'hitscan', 34, 16, 0.8, 0, 'tiro', 'Dois tiros por turno, chumbo espalhado.', { shots: 2, pellets: 5 }),
  uzi:          W('uzi', 'Uzi', 'hitscan', 32, 12, 0.7, 0, 'tiro', 'Rajada rápida que empurra o alvo.', { shots: 1, pellets: 11 }),
  mounted:      W('mounted', 'Arma montada', 'hitscan', 42, 14, 0.9, 0, 'tiro', 'Metralhadora fixa do mapa: fique ao lado e use.', { shots: 1, pellets: 14 }),
  sheep:        W('sheep', 'Carneiro explosivo', 'animal', 55, 66, 1.2, 0, 'animais', 'Anda pelo terreno e explode. Segundo comando detona.'),
  supersheep:   W('supersheep', 'Supercarneiro', 'animal', 55, 66, 1.2, 0.3, 'animais', 'Carneiro voador controlado pelas setas.', { fly: true, control: true }),
  rocketsheep:  W('rocketsheep', 'Carneiro de foguete', 'animal', 55, 66, 1.2, 0.3, 'animais', 'Decola em arco com foguete nas costas.', { fly: true, rocket: true }),
  firesheep:    W('firesheep', 'Carneiro de fogo', 'animal', 50, 64, 1.2, 0, 'animais', 'Solta chamas pelo caminho e explode em fogo.', { fire: true }),
  poisonsheep:  W('poisonsheep', 'Carneiro envenenador', 'animal', 30, 60, 0.9, 0, 'animais', 'Explode numa nuvem de veneno.', { poison: true }),
  oldlady:      W('oldlady', 'Velhinha explosiva', 'animal', 55, 66, 1.2, 0, 'animais', 'Anda devagar reclamando, envenena e explode.', { poison: true, slow: true }),
  turkey:       W('turkey', 'Peru explosivo', 'animal', 50, 62, 1.1, 0.2, 'animais', 'Ave explosiva que voa aos pulos.', { fly: true, hop: true }),
  lacaios:      W('lacaios', 'Lacaios', 'animal', 18, 42, 0.8, 0, 'animais', 'Libera 5 criaturinhas que pulam aleatoriamente pelo terreno e explodem pequenas no fim. Sem controle.', { minions: 5 }),
  rope:         W('rope', 'Corda ninja', 'util', 0, 0, 0, 0, 'utilidades', 'Balance, suba e atravesse o mapa. Não encerra o turno.'),
  parachute:    W('parachute', 'Paraquedas', 'util', 0, 0, 0, 0, 'utilidades', 'Use caindo para pousar sem dano e derivar com as setas.'),
  jetpack:      W('jetpack', 'Jetpack', 'util', 0, 0, 0, 0, 'utilidades', 'Voe por alguns segundos com as setas. Não encerra o turno.'),
  teleport:     W('teleport', 'Teletransporte', 'util', 0, 0, 0, 0, 'utilidades', 'Toque no destino para se reposicionar com segurança.'),
  safeteleport: W('safeteleport', 'Teleporte seguro', 'util', 0, 0, 0, 0, 'utilidades', 'Toque no destino: pouso garantido em chão seguro, mas encerra o turno sem recuo.'),
  dig:          W('dig', 'Escavar', 'util', 0, 26, 0, 0, 'utilidades', 'Maçarico que abre túnel na direção da mira.'),
  girder:       W('girder', 'Viga', 'util', 0, 0, 0, 0, 'utilidades', 'Plataforma sólida no ponto tocado, no ângulo da mira.'),
  turret:       W('turret', 'Sentinela', 'place', 11, 14, 0.4, 0, 'estruturas', 'Torreta que atira em inimigo em movimento no alcance.'),
};

// Inventário por esquema: ammo -1 = infinito, 0 = só caixote/produção,
// delay = rodadas completas até liberar, crate = pode vir em caixote,
// cost = peças para produzir (Intermediário).
const I = (ammo, delay = 0, crate = false, cost = undefined) =>
  (cost === undefined ? { ammo, delay, crate } : { ammo, delay, crate, cost });

export const SCHEMES = {
  classico: {
    id: 'classico', name: 'Clássico', hp: 100, turnTime: 45, roundTime: 20 * 60, craft: false,
    desc: 'Arsenal clássico, armas fortes raras e com atraso. Morte súbita aos 20 min.',
    inv: {
      bazooka: I(-1), grenade: I(-1), cluster: I(2, 1, true), holy: I(0, 3, true),
      banana: I(1, 2, true), dynamite: I(2, 0, true), mine: I(3, 0, true),
      homing: I(2, 1, true), airstrike: I(1, 3, true), bunker: I(0, 3, true),
      vase: I(0, 3, true), present: I(0, 3, true), battery: I(1, 2, true),
      pie: I(1, 1, true), drone: I(0, 2, true), punch: I(-1), bat: I(1, 0, true),
      shotgun: I(2, 0, true), uzi: I(1, 1, true), sheep: I(1, 2, true),
      supersheep: I(0, 3, true), rocketsheep: I(0, 2, true), firesheep: I(0, 2, true),
      poisonsheep: I(0, 2, true), oldlady: I(0, 3, true), turkey: I(0, 2, true), lacaios: I(0, 3, true),
      rope: I(2, 0, true), parachute: I(2, 0, true), jetpack: I(1, 2, true),
      teleport: I(1, 2, true), safeteleport: I(0, 3, true), dig: I(2, 0, true), girder: I(2, 0, true),
      turret: I(1, 2, true),
    },
  },
  intermediario: {
    id: 'intermediario', name: 'Intermediário', hp: 100, turnTime: 45, roundTime: 30 * 60, craft: true,
    desc: 'Colete peças em caixotes e produza armas: ficam prontas no seu próximo turno.',
    inv: {
      bazooka: I(-1), grenade: I(-1), cluster: I(1, 0, true, 2), holy: I(0, 2, true, 6),
      banana: I(0, 1, true, 4), dynamite: I(1, 0, true, 2), mine: I(2, 0, true, 2),
      homing: I(1, 0, true, 3), airstrike: I(0, 2, true, 5), bunker: I(0, 2, true, 5),
      vase: I(0, 2, true, 5), present: I(0, 2, true, 5), battery: I(1, 1, true, 3),
      pie: I(1, 0, true, 2), drone: I(0, 1, true, 5), punch: I(-1), bat: I(1, 0, true, 2),
      shotgun: I(2, 0, true, 2), uzi: I(1, 0, true, 2), sheep: I(0, 1, true, 3),
      supersheep: I(0, 2, true, 6), rocketsheep: I(0, 1, true, 4), firesheep: I(0, 1, true, 4),
      poisonsheep: I(0, 1, true, 4), oldlady: I(0, 2, true, 5), turkey: I(0, 1, true, 4), lacaios: I(0, 2, true, 5),
      rope: I(2, 0, true, 2), parachute: I(2, 0, true, 2), jetpack: I(0, 1, true, 3),
      teleport: I(0, 1, true, 3), safeteleport: I(0, 2, true, 5), dig: I(2, 0, true, 2), girder: I(2, 0, true, 2),
      turret: I(0, 1, true, 3),
    },
  },
  minhocagem: {
    id: 'minhocagem', name: 'Minhocagem total', hp: 200, turnTime: 60, roundTime: 30 * 60, craft: false,
    desc: 'Tudo liberado e infinito, 200 de vida e 60s por turno. Caos total.',
    inv: Object.fromEntries(
      Object.keys(WEAPONS)
        .filter((id) => !['clusterlet', 'bananabit', 'vasebit', 'mounted'].includes(id))
        .map((id) => [id, I(-1, 0, false)]),
    ),
  },
};

export const getScheme = (id) => SCHEMES[id] || SCHEMES.classico;
export const getWeapon = (id) => WEAPONS[id] || null;
