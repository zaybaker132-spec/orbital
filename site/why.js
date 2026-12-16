/* Why Orbital: translations, entrances and the three illustrations (scattered → connected, the Core, compounding).
   The English text lives in index.html (it is what search engines and visitors without JavaScript see);
   this file swaps it for Spanish, French, Portuguese or German. Each translatable element carries data-w="key". */
(function () {
  "use strict";
  var root = document.getElementById("why");
  if (!root) return;
  var reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.documentElement.classList.add("w-js");

  /* ---------------------------------------------------------------- Translations */
  var T = {
    es: {
      nav: "Producto",
      q: "¿Por qué Orbital?",
      lead: "Tu conocimiento nunca debió estar disperso.",
      o1: "Hemos construido nuestra vida digital en decenas de lugares desconectados. Notas en una aplicación, documentos en otra, investigaciones enterradas en pestañas del navegador e ideas perdidas en alguna conversación.",
      o2: "Reunimos más información que nunca y, aun así, gran parte de lo que sabemos sigue desconectada.",
      o3: "Orbital nació para cambiar eso.",
      pk: "El problema",
      ph: "Todo lo que sabes. En todas partes, menos en un mismo lugar.",
      srcs: "Dónde suele estar la información",
      s0: "Conversaciones", s1: "Notas", s2: "Documentos", s3: "Investigación", s4: "Proyectos", s5: "Recuerdos", s6: "Ideas", s7: "Archivos",
      y0: "Buscarlo otra vez", y1: "El contexto se pierde", y2: "Nunca conectadas", y3: "Empezar de cero",
      tk: "El cambio",
      th: "¿Y si todo lo que sabes pudiera funcionar en conjunto?",
      tp: "Orbital reúne tu información en un único entorno interconectado. Tus conversaciones, documentos, recuerdos, investigaciones y proyectos pasan a formar parte de un sistema de conocimiento que crece contigo.",
      ill: "Ilustración",
      r1k: "Conocimiento que conecta",
      r1h: "La información vale más cuando está conectada.",
      r1p: "Una idea del mes pasado puede ser relevante para algo que investigas hoy. Un documento puede contener el contexto que le falta a una conversación. Orbital te ayuda a identificar y conectar esas relaciones, y convierte la información aislada en un sistema de conocimiento más útil.",
      r1c0: "Grafo de conocimiento", r1c1: "Conexiones sugeridas", r1c2: "Relaciones entre conceptos", r1c3: "Detección de contradicciones", r1c4: "Búsqueda universal",
      g0: "Idea · el mes pasado", g1: "Investigación · hoy", g2: "Documento", g3: "Recuerdo", g4: "Conversación", g5: "Nota", g6: "Conexión sugerida",
      r2k: "Investigación que va más allá",
      r2h: "No te limites a encontrar información. Entiéndela.",
      r2p: "La investigación no debería terminar en una lista de enlaces. Orbital te ayuda a investigar preguntas, evaluar fuentes, identificar desacuerdos, poner a prueba hipótesis y convertir los hallazgos en conocimiento sobre el que construir.",
      r2c0: "Investigación profunda", r2c1: "Fuentes citadas", r2c2: "Análisis de fuentes", r2c3: "Laboratorio de contradicciones", r2c4: "Hipótesis", r2c5: "Linaje de la investigación", r2c6: "Documentos de investigación vivos",
      r2n: "Las conclusiones remiten a los hallazgos y las fuentes en que se basan, para que puedas comprobarlas tú mismo.",
      l0: "Tu pregunta", l1: "Conclusión", l2: "Hallazgo", l3: "Fuente", l4: "Las fuentes discrepan",
      ck: "El Núcleo",
      ch: "Todo se une en el Núcleo.",
      cp: "En el centro de Orbital hay una representación viva de tu conocimiento. Mientras piensas, investigas, aprendes y conectas ideas, el Núcleo refleja la actividad de todo tu entorno.",
      coreAlt: "El Núcleo: partículas que pasan de un mapa de conocimiento a una esfera",
      statesAlt: "Mostrar un estado del Núcleo",
      st0: "Pensando", st1: "Investigando", st2: "Aprendiendo", st3: "Conectando", st4: "Voz",
      cc: "El Núcleo real, funcionando en directo en tu navegador.",
      mh: "Cuanto más sabes, más puedes construir.",
      mp1: "Cada conversación, descubrimiento, documento e idea añade una pieza más a tu conocimiento. Con el tiempo, esas piezas se conectan. El contexto se acumula. El trabajo anterior vuelve a ser útil. Las ideas nuevas tienen una base sobre la que crecer.",
      mp2: "En lugar de empezar de cero una y otra vez, construyes continuamente sobre todo lo que has aprendido.",
      framesAlt: "Un sistema de conocimiento que crece con el tiempo",
      f0: "Primer día", f0s: "Unas pocas piezas", f1: "Un mes", f1s: "Primeros vínculos", f2: "Seis meses", f2s: "Se acumula el contexto", f3: "Un año", f3s: "Un solo sistema",
      fh0: "Deja de empezar de cero.", fh1: "Empieza a construir sobre todo.",
      fp: "Tus ideas, tu conocimiento, tus investigaciones y tu trabajo merecen algo más que lugares desconectados. Dale a todo un lugar donde reunirse con Orbital.",
      b0: "Descargar Orbital", b1: "Ver el recorrido", bm: "Gratis para Mac, Windows y Linux",
      x3k: "Respuestas a tu medida",
      x3h: "Pídelo una vez. Recuerda lo que esperas.",
      x3p: "Cuando tienes que hacer una pregunta de seguimiento, como cómo citar la frase que acaba de darte, Orbital anota lo que faltaba y lo incluye la próxima vez, en todas las conversaciones.",
      x3c0: "Aprende de tus preguntas de seguimiento",
      x3c1: "Recuerda lo que pides",
      x3c2: "Puedes editarlo o desactivarlo",
      x3c3: "Nunca inventa una fuente",
      x3n: "No se reentrena nada: lo que aprende es texto sencillo que puedes leer y cambiar en Ajustes.",
      x3b: "Beta · web",
      x3alt: "Ilustración: Orbital da una cita, le preguntan cómo citarla y, a la semana siguiente, incluye la referencia sin que se lo pidan",
      x3d0: "Lunes",
      x3u0: "Dame una cita sobre el progreso.",
      x3u1: "¿Cómo la cito entre paréntesis?",
      x3chip: "Anotado para la próxima vez: incluir la referencia con cada cita",
      x3d1: "La semana siguiente",
      x3u2: "Una cita sobre el valor, por favor.",
    },
    fr: {
      nav: "Produit",
      q: "Pourquoi Orbital ?",
      lead: "Vos connaissances n'ont jamais été faites pour être dispersées.",
      o1: "Nous avons bâti nos vies numériques sur des dizaines d'endroits sans lien entre eux. Des notes dans une application, des documents dans une autre, des recherches enfouies dans des onglets du navigateur et des idées perdues quelque part dans des conversations.",
      o2: "Nous accumulons plus d'informations que jamais, et pourtant une grande partie de ce que nous savons reste déconnectée.",
      o3: "Orbital a été conçu pour changer cela.",
      pk: "Le problème",
      ph: "Tout ce que vous savez. Partout, sauf au même endroit.",
      srcs: "Là où l'information se trouve d'habitude",
      s0: "Conversations", s1: "Notes", s2: "Documents", s3: "Recherches", s4: "Projets", s5: "Souvenirs", s6: "Idées", s7: "Fichiers",
      y0: "Le chercher encore", y1: "Le contexte se perd", y2: "Jamais reliées", y3: "Tout recommencer",
      tk: "Le tournant",
      th: "Et si tout ce que vous savez pouvait fonctionner ensemble ?",
      tp: "Orbital réunit vos informations dans un environnement unique et interconnecté. Vos conversations, documents, souvenirs, recherches et projets s'intègrent à un système de connaissances qui grandit avec vous.",
      ill: "Illustration",
      r1k: "Des connaissances qui se relient",
      r1h: "L'information prend de la valeur quand elle est reliée.",
      r1p: "Une idée du mois dernier peut éclairer ce que vous recherchez aujourd'hui. Un document peut contenir le contexte qui manque à une conversation. Orbital vous aide à repérer et à relier ces liens, pour faire d'informations isolées un système de connaissances plus utile.",
      r1c0: "Graphe de connaissances", r1c1: "Connexions suggérées", r1c2: "Relations entre concepts", r1c3: "Détection des contradictions", r1c4: "Recherche universelle",
      g0: "Idée · le mois dernier", g1: "Recherche · aujourd'hui", g2: "Document", g3: "Souvenir", g4: "Conversation", g5: "Note", g6: "Connexion suggérée",
      r2k: "Une recherche qui va plus loin",
      r2h: "Ne vous contentez pas de trouver l'information. Comprenez-la.",
      r2p: "Une recherche ne devrait pas s'arrêter à une liste de liens. Orbital vous aide à explorer des questions, évaluer des sources, repérer les désaccords, tester des hypothèses et transformer vos résultats en connaissances sur lesquelles bâtir.",
      r2c0: "Recherche approfondie", r2c1: "Sources citées", r2c2: "Analyse des sources", r2c3: "Labo des contradictions", r2c4: "Hypothèses", r2c5: "Généalogie de la recherche", r2c6: "Documents de recherche vivants",
      r2n: "Les conclusions renvoient aux résultats et aux sources qui les fondent, pour que vous puissiez les vérifier vous-même.",
      l0: "Votre question", l1: "Conclusion", l2: "Résultat", l3: "Source", l4: "Les sources divergent",
      ck: "Le Noyau",
      ch: "Tout se rejoint dans le Noyau.",
      cp: "Au centre d'Orbital se trouve une représentation vivante de vos connaissances. Quand vous réfléchissez, recherchez, apprenez et reliez des idées, le Noyau reflète l'activité de tout votre environnement.",
      coreAlt: "Le Noyau : des particules qui passent d'une carte de connaissances à une sphère",
      statesAlt: "Afficher un état du Noyau",
      st0: "Réflexion", st1: "Recherche", st2: "Apprentissage", st3: "Connexion", st4: "Voix",
      cc: "Le vrai Noyau, en direct dans votre navigateur.",
      mh: "Plus vous savez, plus vous pouvez bâtir.",
      mp1: "Chaque conversation, découverte, document et idée ajoute une pièce à vos connaissances. Avec le temps, ces pièces se relient. Le contexte s'accumule. Le travail passé redevient utile. Les nouvelles idées ont une base sur laquelle s'appuyer.",
      mp2: "Au lieu de toujours recommencer, vous bâtissez sans cesse sur tout ce que vous avez appris.",
      framesAlt: "Un système de connaissances qui grandit avec le temps",
      f0: "Premier jour", f0s: "Quelques pièces", f1: "Un mois", f1s: "Premiers liens", f2: "Six mois", f2s: "Le contexte s'étoffe", f3: "Un an", f3s: "Un seul système",
      fh0: "Arrêtez de repartir de zéro.", fh1: "Bâtissez sur tout ce que vous savez.",
      fp: "Vos idées, vos connaissances, vos recherches et votre travail méritent mieux que des endroits sans lien. Donnez à tout un lieu où se rejoindre, avec Orbital.",
      b0: "Télécharger Orbital", b1: "Faire la visite", bm: "Gratuit pour Mac, Windows et Linux",
      x3k: "Des réponses à votre mesure",
      x3h: "Demandez une fois. Orbital retient vos attentes.",
      x3p: "Quand vous devez poser une question de suivi, par exemple comment citer la phrase qu'il vient de vous donner, Orbital note ce qui manquait et l'inclut la fois suivante, dans toutes les conversations.",
      x3c0: "Apprend de vos questions de suivi",
      x3c1: "Retient ce que vous demandez",
      x3c2: "Modifiable ou désactivable",
      x3c3: "N'invente jamais de source",
      x3n: "Rien n'est réentraîné : ce qu'il apprend est du texte simple que vous pouvez lire et modifier dans les Réglages.",
      x3b: "Bêta · web",
      x3alt: "Illustration : Orbital donne une citation, on lui demande comment la citer et, la semaine suivante, il ajoute la référence sans qu'on le demande",
      x3d0: "Lundi",
      x3u0: "Donne-moi une citation sur le progrès.",
      x3u1: "Comment la citer entre parenthèses ?",
      x3chip: "Noté pour la prochaine fois : ajouter la référence à chaque citation",
      x3d1: "La semaine suivante",
      x3u2: "Une citation sur le courage, s'il te plaît.",
    },
    pt: {
      nav: "Produto",
      q: "Por que Orbital?",
      lead: "Seu conhecimento nunca foi feito para ficar espalhado.",
      o1: "Construímos nossa vida digital em dezenas de lugares desconectados. Notas em um aplicativo, documentos em outro, pesquisas enterradas em abas do navegador e ideias perdidas em alguma conversa.",
      o2: "Reunimos mais informação do que nunca e, ainda assim, muito do que sabemos continua desconectado.",
      o3: "O Orbital foi criado para mudar isso.",
      pk: "O problema",
      ph: "Tudo o que você sabe. Em todo lugar, menos no mesmo lugar.",
      srcs: "Onde a informação costuma ficar",
      s0: "Conversas", s1: "Notas", s2: "Documentos", s3: "Pesquisas", s4: "Projetos", s5: "Memórias", s6: "Ideias", s7: "Arquivos",
      y0: "Procurar de novo", y1: "O contexto se perde", y2: "Nunca conectadas", y3: "Começar do zero",
      tk: "A virada",
      th: "E se tudo o que você sabe pudesse funcionar junto?",
      tp: "O Orbital reúne suas informações em um único ambiente interconectado. Suas conversas, documentos, memórias, pesquisas e projetos passam a fazer parte de um sistema de conhecimento que cresce com você.",
      ill: "Ilustração",
      r1k: "Conhecimento que se conecta",
      r1h: "A informação vale mais quando está conectada.",
      r1p: "Uma ideia do mês passado pode ser relevante para algo que você está pesquisando hoje. Um documento pode conter o contexto que falta em uma conversa. O Orbital ajuda a identificar e conectar essas relações, transformando informações isoladas em um sistema de conhecimento mais útil.",
      r1c0: "Grafo de conhecimento", r1c1: "Conexões sugeridas", r1c2: "Relações entre conceitos", r1c3: "Identificação de contradições", r1c4: "Busca universal",
      g0: "Ideia · mês passado", g1: "Pesquisa · hoje", g2: "Documento", g3: "Memória", g4: "Conversa", g5: "Nota", g6: "Conexão sugerida",
      r2k: "Pesquisa que vai mais fundo",
      r2h: "Não apenas encontre informação. Entenda.",
      r2p: "A pesquisa não deveria terminar em uma lista de links. O Orbital ajuda você a investigar perguntas, avaliar fontes, identificar divergências, testar hipóteses e transformar descobertas em conhecimento sobre o qual construir.",
      r2c0: "Pesquisa aprofundada", r2c1: "Fontes citadas", r2c2: "Análise de fontes", r2c3: "Laboratório de contradições", r2c4: "Hipóteses", r2c5: "Linhagem da pesquisa", r2c6: "Documentos de pesquisa vivos",
      r2n: "As conclusões apontam para as descobertas e fontes em que se baseiam, para que você mesmo possa conferi-las.",
      l0: "Sua pergunta", l1: "Conclusão", l2: "Descoberta", l3: "Fonte", l4: "As fontes divergem",
      ck: "O Núcleo",
      ch: "Tudo se encontra no Núcleo.",
      cp: "No centro do Orbital há uma representação viva do seu conhecimento. Enquanto você pensa, pesquisa, aprende e conecta ideias, o Núcleo reflete a atividade de todo o seu ambiente.",
      coreAlt: "O Núcleo: partículas que passam de um mapa de conhecimento para uma esfera",
      statesAlt: "Mostrar um estado do Núcleo",
      st0: "Pensando", st1: "Pesquisando", st2: "Aprendendo", st3: "Conectando", st4: "Voz",
      cc: "O Núcleo de verdade, rodando ao vivo no seu navegador.",
      mh: "Quanto mais você sabe, mais pode construir.",
      mp1: "Cada conversa, descoberta, documento e ideia acrescenta mais uma peça ao seu conhecimento. Com o tempo, essas peças se conectam. O contexto se acumula. O trabalho anterior volta a ser útil. As novas ideias têm uma base sobre a qual crescer.",
      mp2: "Em vez de recomeçar o tempo todo, você constrói continuamente sobre tudo o que aprendeu.",
      framesAlt: "Um sistema de conhecimento crescendo com o tempo",
      f0: "Primeiro dia", f0s: "Algumas peças", f1: "Um mês", f1s: "Primeiras ligações", f2: "Seis meses", f2s: "O contexto cresce", f3: "Um ano", f3s: "Um só sistema",
      fh0: "Pare de começar do zero.", fh1: "Comece a construir sobre tudo.",
      fp: "Suas ideias, seu conhecimento, suas pesquisas e seu trabalho merecem mais do que lugares desconectados. Dê a tudo um lugar para se juntar, com o Orbital.",
      b0: "Baixar Orbital", b1: "Fazer o tour", bm: "Grátis para Mac, Windows e Linux",
      x3k: "Respostas do seu jeito",
      x3h: "Peça uma vez. Ele lembra o que você espera.",
      x3p: "Quando você precisa fazer uma pergunta de acompanhamento, como citar a frase que ele acabou de dar, o Orbital anota o que faltou e inclui da próxima vez, em todas as conversas.",
      x3c0: "Aprende com suas perguntas de acompanhamento",
      x3c1: "Lembra o que você pede",
      x3c2: "Você pode editar ou desativar",
      x3c3: "Nunca inventa uma fonte",
      x3n: "Nada é retreinado: o que ele aprende é texto simples que você pode ler e alterar nas Configurações.",
      x3b: "Beta · web",
      x3alt: "Ilustração: o Orbital dá uma citação, alguém pergunta como citá-la e, na semana seguinte, ele inclui a referência sem que ninguém peça",
      x3d0: "Segunda-feira",
      x3u0: "Me dê uma citação sobre progresso.",
      x3u1: "Como cito isso entre parênteses?",
      x3chip: "Anotado para a próxima vez: incluir a referência com cada citação",
      x3d1: "Na semana seguinte",
      x3u2: "Uma citação sobre coragem, por favor.",
    },
    de: {
      nav: "Produkt",
      q: "Warum Orbital?",
      lead: "Dein Wissen war nie dafür gedacht, verstreut zu sein.",
      o1: "Wir haben unser digitales Leben auf Dutzende voneinander getrennte Orte verteilt. Notizen in einer App, Dokumente in einer anderen, Recherchen in Browser-Tabs vergraben und Ideen irgendwo in Unterhaltungen verloren.",
      o2: "Wir sammeln mehr Informationen als je zuvor, und doch bleibt so vieles von dem, was wir wissen, unverbunden.",
      o3: "Orbital wurde gebaut, um das zu ändern.",
      pk: "Das Problem",
      ph: "Alles, was du weißt. Überall, nur nicht zusammen.",
      srcs: "Wo Informationen meist liegen",
      s0: "Unterhaltungen", s1: "Notizen", s2: "Dokumente", s3: "Recherchen", s4: "Projekte", s5: "Erinnerungen", s6: "Ideen", s7: "Dateien",
      y0: "Schon wieder suchen", y1: "Der Kontext geht verloren", y2: "Nie verbunden", y3: "Von vorn anfangen",
      tk: "Die Wende",
      th: "Was wäre, wenn alles, was du weißt, zusammenarbeiten könnte?",
      tp: "Orbital bringt deine Informationen in eine gemeinsame, vernetzte Umgebung. Deine Unterhaltungen, Dokumente, Erinnerungen, Recherchen und Projekte werden Teil eines Wissenssystems, das mit dir wächst.",
      ill: "Illustration",
      r1k: "Wissen, das sich verbindet",
      r1h: "Informationen werden wertvoller, wenn sie verbunden sind.",
      r1p: "Eine Idee vom letzten Monat kann für etwas wichtig sein, das du heute recherchierst. Ein Dokument kann den fehlenden Kontext zu einer Unterhaltung enthalten. Orbital hilft dir, solche Zusammenhänge zu erkennen und zu verbinden, und macht aus vereinzelten Informationen ein nützlicheres Wissenssystem.",
      r1c0: "Wissensgraph", r1c1: "Vorgeschlagene Verbindungen", r1c2: "Beziehungen zwischen Begriffen", r1c3: "Erkannte Widersprüche", r1c4: "Universelle Suche",
      g0: "Idee · letzter Monat", g1: "Recherche · heute", g2: "Dokument", g3: "Erinnerung", g4: "Unterhaltung", g5: "Notiz", g6: "Vorgeschlagene Verbindung",
      r2k: "Recherche, die tiefer geht",
      r2h: "Finde nicht nur Informationen. Verstehe sie.",
      r2p: "Recherche sollte nicht mit einer Sammlung von Links enden. Orbital hilft dir, Fragen zu untersuchen, Quellen zu bewerten, Widersprüche zu erkennen, Hypothesen zu prüfen und Ergebnisse in Wissen zu verwandeln, auf dem du aufbauen kannst.",
      r2c0: "Tiefenrecherche", r2c1: "Zitierte Quellen", r2c2: "Quellenanalyse", r2c3: "Widerspruchslabor", r2c4: "Hypothesen", r2c5: "Herkunft der Ergebnisse", r2c6: "Lebende Recherchedokumente",
      r2n: "Schlussfolgerungen führen zu den Ergebnissen und Quellen zurück, auf denen sie beruhen, damit du sie selbst prüfen kannst.",
      l0: "Deine Frage", l1: "Schlussfolgerung", l2: "Ergebnis", l3: "Quelle", l4: "Quellen widersprechen sich",
      ck: "Der Core",
      ch: "Im Core kommt alles zusammen.",
      cp: "Im Zentrum von Orbital steht eine lebendige Darstellung deines Wissens. Während du denkst, recherchierst, lernst und Ideen verbindest, spiegelt der Core die Aktivität in deiner gesamten Umgebung wider.",
      coreAlt: "Der Core: Partikel, die sich von einer Wissenskarte zu einer Kugel sammeln",
      statesAlt: "Einen Zustand des Core zeigen",
      st0: "Denkt nach", st1: "Recherchiert", st2: "Lernt", st3: "Verbindet", st4: "Stimme",
      cc: "Der echte Core, live in deinem Browser.",
      mh: "Je mehr du weißt, desto mehr kannst du aufbauen.",
      mp1: "Jede Unterhaltung, jede Entdeckung, jedes Dokument und jede Idee fügt deinem Wissen ein weiteres Stück hinzu. Mit der Zeit verbinden sich diese Stücke. Kontext sammelt sich an. Frühere Arbeit wird wieder nützlich. Neue Ideen haben etwas, auf dem sie aufbauen können.",
      mp2: "Statt ständig von vorn anzufangen, baust du fortlaufend auf allem auf, was du gelernt hast.",
      framesAlt: "Ein Wissenssystem, das mit der Zeit wächst",
      f0: "Erster Tag", f0s: "Ein paar Stücke", f1: "Ein Monat", f1s: "Erste Verbindungen", f2: "Sechs Monate", f2s: "Kontext wächst", f3: "Ein Jahr", f3s: "Ein System",
      fh0: "Hör auf, bei null anzufangen.", fh1: "Bau auf allem auf.",
      fp: "Deine Ideen, dein Wissen, deine Recherchen und deine Arbeit verdienen mehr als getrennte Orte. Gib allem einen Ort, an dem es zusammenkommt: mit Orbital.",
      b0: "Orbital herunterladen", b1: "Zur Tour", bm: "Kostenlos für Mac, Windows und Linux",
      x3k: "Antworten, die zu dir passen",
      x3h: "Einmal fragen. Orbital merkt sich, was du erwartest.",
      x3p: "Wenn du nachfragen musst, etwa wie du das Zitat angibst, das es dir gerade gegeben hat, notiert Orbital, was gefehlt hat, und ergänzt es beim nächsten Mal, in jedem Gespräch.",
      x3c0: "Lernt aus deinen Nachfragen",
      x3c1: "Merkt sich, worum du bittest",
      x3c2: "Bearbeiten oder abschalten",
      x3c3: "Erfindet nie eine Quelle",
      x3n: "Nichts wird neu trainiert: Was es lernt, ist einfacher Text, den du in den Einstellungen lesen und ändern kannst.",
      x3b: "Beta · Web",
      x3alt: "Illustration: Orbital liefert ein Zitat, wird gefragt, wie man es angibt, und fügt die Quellenangabe in der Woche darauf von selbst hinzu",
      x3d0: "Montag",
      x3u0: "Gib mir ein Zitat über Fortschritt.",
      x3u1: "Wie gebe ich das in Klammern an?",
      x3chip: "Für nächstes Mal notiert: Quellenangabe zu jedem Zitat",
      x3d1: "In der Woche darauf",
      x3u2: "Ein Zitat über Mut, bitte.",
    },
  };
  var LANGS = ["en", "es", "fr", "pt", "de"];
  // The rest of the site is English only for now, so the visitor's browser language is NOT applied
  // automatically (that would mix languages on one page). Set this to true once the whole site is translated.
  // Until then a language can be chosen with ?lang=es (or fr, pt, de), which is also how it is tested.
  var AUTO_DETECT = false;
  var EN = {};
  root.querySelectorAll("[data-w]").forEach(function (el) { EN[el.getAttribute("data-w")] = el.textContent; });
  root.querySelectorAll("[data-w-aria]").forEach(function (el) { EN[el.getAttribute("data-w-aria")] = el.getAttribute("aria-label"); });
  var navLink = document.querySelector('nav.links a[href="#why"]');
  if (navLink) EN.nav = navLink.textContent;
  EN.ill = "Illustration";

  function pickLang() {
    var q = null;
    try { q = new URLSearchParams(location.search).get("lang"); } catch (e) {}
    if (q && LANGS.indexOf(q) >= 0) return q;
    if (!AUTO_DETECT) return "en";
    var list = navigator.languages || [navigator.language || "en"];
    for (var i = 0; i < list.length; i++) { var l = String(list[i]).slice(0, 2).toLowerCase(); if (LANGS.indexOf(l) >= 0) return l; }
    return "en";
  }
  var lang = "en";
  var t = function (k) { return (lang !== "en" && T[lang] && T[lang][k]) || EN[k] || ""; };
  var onLang = [];
  function setLang(l) {
    lang = LANGS.indexOf(l) >= 0 ? l : "en";
    root.setAttribute("lang", lang);
    root.querySelectorAll("[data-w]").forEach(function (el) { el.textContent = t(el.getAttribute("data-w")); });
    root.querySelectorAll("[data-w-aria]").forEach(function (el) { el.setAttribute("aria-label", t(el.getAttribute("data-w-aria"))); });
    if (navLink) { navLink.textContent = t("nav"); navLink.setAttribute("lang", lang); }
    onLang.forEach(function (f) { f(); });
  }

  /* ---------------------------------------------------------------- Entrances */
  var io = "IntersectionObserver" in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { rootMargin: "0px 0px -12% 0px", threshold: 0.08 }) : null;
  function reveal(el) { if (io && !reduced) io.observe(el); else el.classList.add("in"); }
  root.querySelectorAll(".rv, .w-ill").forEach(reveal);
  // Line lengths for the drawn edges in the two small illustrations.
  root.querySelectorAll(".w-ill .e.draw").forEach(function (l) { try { l.style.setProperty("--len", Math.ceil(l.getTotalLength()) + 1); } catch (e) {} });

  /* ---------------------------------------------------------------- Helpers */
  function rng(seed) { return function () { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; var x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var smooth = function (v) { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
  var SVGNS = "http://www.w3.org/2000/svg";
  function svgEl(name, attrs, parent) { var e = document.createElementNS(SVGNS, name); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  // The Core's cluster colours, one per source.
  var SRC = [
    { k: "s0", c: "#1fd0ff" }, { k: "s1", c: "#ffd23a" }, { k: "s2", c: "#2f7dff" }, { k: "s3", c: "#b02bff" },
    { k: "s4", c: "#a6ff2e" }, { k: "s5", c: "#ff2bd6" }, { k: "s6", c: "#ff5a1f" }, { k: "s7", c: "#2cff7a" },
  ];

  /* ---------------------------------------------------------------- Scattered → connected */
  // Where the eight sources sit while they're separate islands (wide and tall layouts), and their order around
  // the connected ring, chosen so related things sit side by side (conversations next to memories, documents
  // next to research, projects next to ideas).
  var SCATTER_WIDE = [[0.08, 0.16], [0.40, 0.08], [0.70, 0.18], [0.52, 0.44], [0.80, 0.60], [0.12, 0.60], [0.36, 0.86], [0.66, 0.88]];
  var SCATTER_TALL = [[0.06, 0.06], [0.60, 0.15], [0.12, 0.29], [0.56, 0.41], [0.06, 0.57], [0.58, 0.69], [0.10, 0.83], [0.62, 0.93]];
  var RING = [0, 5, 1, 6, 4, 3, 2, 7];
  var SYMPTOMS = [["y0", 3], ["y1", 0], ["y2", 6], ["y3", 4]];
  var CHORDS = [[0, 3], [5, 2], [4, 1], [6, 3], [7, 4], [0, 1], [2, 3], [5, 6]];

  function Field(el, fixed) {
    var R = rng(7), w = 0, h = 0;
    var svg = svgEl("svg", { "aria-hidden": "true", focusable: "false" }, el);
    var gEdges = svgEl("g", {}, svg), gNodes = svgEl("g", {}, svg);
    var tag = document.createElement("span"); tag.className = "w-tag"; el.appendChild(tag);
    var nodes = [], edges = [];
    // 8 sources + 6 fragments each.
    SRC.forEach(function (s, i) {
      var n = { src: i, main: true, c: s.c, seed: R() * 6.28, r: 4.6 };
      n.dot = svgEl("circle", { r: n.r, fill: s.c }, gNodes);
      n.label = document.createElement("span"); n.label.className = "w-src"; el.appendChild(n.label);
      nodes.push(n);
      for (var j = 0; j < 6; j++) {
        var f = { src: i, main: false, c: s.c, seed: R() * 6.28, r: 1.6 + R() * 1.6, ang: R() * 6.28, rad: 0.35 + R() * 0.65, t: 0.22 + R() * 0.62, jit: (R() - 0.5) * 0.7, out: R() < 0.25 };
        f.dot = svgEl("circle", { r: f.r, fill: s.c, opacity: (0.55 + R() * 0.4).toFixed(2) }, gNodes);
        nodes.push(f);
      }
    });
    var mains = nodes.filter(function (n) { return n.main; });
    // Each source with its own fragments (visible throughout: things are organised, just apart).
    nodes.forEach(function (n) { if (!n.main) edges.push({ a: mains[n.src], b: n, kind: "own" }); });
    // Dead ends while apart.
    mains.forEach(function (m) { for (var j = 0; j < 2; j++) edges.push({ a: m, kind: "stub", ang: R() * 6.28, len: 40 + R() * 46 }); });
    // Connections that form.
    CHORDS.forEach(function (p, i) { edges.push({ a: mains[p[0]], b: mains[p[1]], kind: "chord", i: i }); });
    for (var i = 0; i < RING.length; i++) edges.push({ a: mains[RING[i]], b: mains[RING[(i + 1) % RING.length]], kind: "chord", i: 8 + i });
    var frags = nodes.filter(function (n) { return !n.main; });
    for (var x = 0; x < 20; x++) {
      var a = frags[Math.floor(R() * frags.length)], b = frags[Math.floor(R() * frags.length)];
      if (a.src !== b.src) edges.push({ a: a, b: b, kind: "cross", i: x });
    }
    edges.forEach(function (e) {
      e.el = svgEl("line", { class: e.kind === "stub" ? "ln stub" : "ln" }, gEdges);
      if (e.kind === "chord" && e.i >= 8) e.el.style.stroke = e.a.c; // the ring takes the sources' colours
    });
    var syms = SYMPTOMS.map(function (s) { var el2 = document.createElement("span"); el2.className = "w-sym"; el.appendChild(el2); return { k: s[0], src: s[1], el: el2 }; });
    function texts() {
      mains.forEach(function (m) { m.label.textContent = t(SRC[m.src].k); });
      syms.forEach(function (s) { s.el.textContent = t(s.k); });
      tag.textContent = t("ill");
    }
    texts(); onLang.push(texts);

    function layout() {
      w = el.clientWidth; h = el.clientHeight;
      if (!w || !h) return;
      svg.setAttribute("viewBox", "0 0 " + w + " " + h);
      var tall = w / h < 0.95, S = tall ? SCATTER_TALL : SCATTER_WIDE;
      var cx = w / 2, cy = h * (tall ? 0.5 : 0.48), r = Math.min(w, h) * (tall ? 0.36 : 0.38), rx = Math.min(w * 0.42, r * (tall ? 1.05 : 1.32)), ry = r;
      var unit = Math.min(w, h);
      mains.forEach(function (m) {
        m.ax = S[m.src][0] * w + 14; m.ay = S[m.src][1] * h + 8;
        var k = RING.indexOf(m.src), ang = -Math.PI / 2 + (k / RING.length) * Math.PI * 2;
        m.bx = cx + Math.cos(ang) * rx; m.by = cy + Math.sin(ang) * ry; m.ang = ang;
      });
      frags.forEach(function (f) {
        var m = mains[f.src], d = 10 + f.rad * unit * 0.07;
        f.ax = m.ax + Math.cos(f.ang) * d; f.ay = m.ay + Math.sin(f.ang) * d;
        var tt = f.out ? 1.16 : f.t, ang = m.ang + f.jit * (f.out ? 0.25 : 0.55);
        f.bx = cx + Math.cos(ang) * rx * tt; f.by = cy + Math.sin(ang) * ry * tt;
      });
      draw(cur, now);
    }
    var cur = fixed != null ? fixed : 0, now = 0;
    function draw(p, time) {
      if (!w) return;
      var drift = reduced ? 0 : 1;
      nodes.forEach(function (n) {
        var q = smooth((p - 0.16 - n.src * 0.018 - (n.main ? 0 : 0.03)) / 0.42);
        var amp = drift * (n.main ? 2.2 : 3.4) * (1 - q * 0.6);
        n.q = q;
        n.x = n.ax + (n.bx - n.ax) * q + Math.sin(time * 0.0006 + n.seed) * amp;
        n.y = n.ay + (n.by - n.ay) * q + Math.cos(time * 0.0005 + n.seed * 1.3) * amp;
        n.dot.setAttribute("cx", n.x.toFixed(1)); n.dot.setAttribute("cy", n.y.toFixed(1));
      });
      mains.forEach(function (m) {
        var right = m.x > w - 150;
        m.label.style.transform = "translate3d(" + (m.x + (right ? -10 : 10)).toFixed(1) + "px," + (m.y - 7).toFixed(1) + "px,0)" + (right ? " translateX(-100%)" : "");
      });
      var apart = 1 - smooth(p / 0.3);
      edges.forEach(function (e) {
        var A = e.a, x2, y2, op;
        if (e.kind === "stub") {
          x2 = A.x + Math.cos(e.ang) * e.len; y2 = A.y + Math.sin(e.ang) * e.len; op = apart;
        } else {
          var k = 1;
          if (e.kind !== "own") k = smooth((p - 0.42 - e.i * 0.008) / 0.26);
          x2 = A.x + (e.b.x - A.x) * k; y2 = A.y + (e.b.y - A.y) * k;
          op = e.kind === "own" ? 1 : e.kind === "chord" ? k * (e.i >= 8 ? 0.6 : 1.4) : k * 0.75;
        }
        e.el.setAttribute("x1", A.x.toFixed(1)); e.el.setAttribute("y1", A.y.toFixed(1));
        e.el.setAttribute("x2", x2.toFixed(1)); e.el.setAttribute("y2", y2.toFixed(1));
        e.el.style.opacity = op.toFixed(3);
      });
      syms.forEach(function (s, i) {
        var m = mains[s.src], right = m.x > w - 170;
        s.el.style.opacity = (apart * (fixed != null ? 1 : smooth((time - 400 - i * 260) / 700))).toFixed(3);
        s.el.style.transform = "translate3d(" + (m.x + (right ? -10 : 10)).toFixed(1) + "px," + (m.y + 10).toFixed(1) + "px,0)" + (right ? " translateX(-100%)" : "");
      });
    }
    new ResizeObserver(layout).observe(el);
    layout();
    return { set: function (p, time) { cur = p; now = time; draw(p, time); }, layout: layout };
  }

  var story = document.getElementById("w-story");
  var fa = story.querySelector(".w-field-a"), fb = story.querySelector(".w-field-b");
  var cA = story.querySelector(".w-cA"), cB = story.querySelector(".w-cB");
  var narrow = innerWidth <= 820;
  if (reduced || narrow) {
    // Two pictures: apart (after the problem) and connected (after the shift), no scroll-linked motion.
    // On phones and tablets (not with reduced motion) the first drifts gently and the second gathers
    // from apart to connected once when it comes into view.
    var f1 = Field(fa, reduced ? 0 : null), f2 = Field(fb, reduced ? 1 : null);
    cB.after(fb);
    f1.set(0, 0); f2.set(reduced ? 1 : 0, 0);
    if (!reduced) {
      var vis = [false, false], startB = null, loop = false;
      var run = function (time) {
        if (!vis[0] && !vis[1]) { loop = false; return; }
        if (vis[0]) f1.set(0, time);
        if (vis[1]) { if (startB === null) startB = time + 300; f2.set(0.12 + 0.88 * smooth((time - startB) / 2600), time + 4000); }
        requestAnimationFrame(run);
      };
      [fa, fb].forEach(function (el, i) {
        new IntersectionObserver(function (es) {
          vis[i] = es[0].intersectionRatio >= (i ? 0.5 : 0.01);
          if ((vis[0] || vis[1]) && !loop) { loop = true; requestAnimationFrame(run); }
        }, { threshold: [0, 0.01, 0.5] }).observe(el);
      });
    }
  } else {
    story.classList.add("w-live");
    var field = Field(fb, null), running = false, visible = false;
    var progress = function () {
      var r = story.getBoundingClientRect(), span = r.height - (innerHeight - 56);
      return span > 0 ? clamp(-r.top / span, 0, 1) : 0;
    };
    var t0 = performance.now();
    var tick = function (time) {
      if (!visible) { running = false; return; }
      var p = progress();
      field.set(p, time - t0);
      var a = 1 - smooth((p - 0.26) / 0.12), b = smooth((p - 0.46) / 0.14);
      cA.style.opacity = a.toFixed(3); cA.style.transform = "translateY(" + (-(1 - a) * 18).toFixed(1) + "px)";
      cB.style.opacity = b.toFixed(3); cB.style.transform = "translateY(" + ((1 - b) * 18).toFixed(1) + "px)";
      cA.style.visibility = a < 0.01 ? "hidden" : ""; cB.style.visibility = b < 0.01 ? "hidden" : "";
      requestAnimationFrame(tick);
    };
    new IntersectionObserver(function (es) {
      visible = es[0].isIntersecting;
      if (visible && !running) { running = true; requestAnimationFrame(tick); }
    }).observe(story);
  }

  /* ---------------------------------------------------------------- The Core */
  var block = document.getElementById("w-core-block"), coreEl = document.getElementById("w-core");
  var buttons = Array.prototype.slice.call(block.querySelectorAll(".w-states button"));
  var core = null, coreVisible = false, auto = !reduced, idx = -1, cycle = null, voiceTimer = null, seen = false;
  function syncTheme() { if (core && core.setTheme) core.setTheme(document.documentElement.classList.contains("light")); }
  function show(i) {
    idx = i;
    buttons.forEach(function (b, j) { b.setAttribute("aria-pressed", String(j === i)); });
    if (!core) return;
    var s = i >= 0 ? buttons[i].getAttribute("data-state") : "idle";
    clearInterval(voiceTimer); voiceTimer = null;
    if (s === "voice") {
      core.setState("idle"); core.setVoice({ speaking: true, listening: false });
      voiceTimer = setInterval(function () { if (coreVisible) core.word(); }, 230);
    } else {
      core.setVoice({ speaking: false, listening: false });
      core.setState(s);
    }
  }
  function startCycle() {
    clearInterval(cycle);
    if (!auto) return;
    cycle = setInterval(function () { if (coreVisible) show((idx + 1) % buttons.length); }, 3400);
  }
  buttons.forEach(function (b, i) {
    b.addEventListener("click", function () { auto = false; clearInterval(cycle); show(idx === i ? -1 : i); });
  });
  function mountCore() {
    if (core || !window.OrbitalCore) return;
    core = window.OrbitalCore.mountNeuralCore(coreEl, { shiftX: 0.2, lines: 0.5 });
    if (!core) return;
    syncTheme();
    new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  }
  // Mounted shortly before it scrolls into view; the graph-to-orb gathering replays each time it's reached.
  var near = false;
  new IntersectionObserver(function (es) { near = es[0].isIntersecting; if (near) mountCore(); }, { rootMargin: "600px 0px" }).observe(block);
  // The Core's script loads after the first paint; mount then if this block is already close.
  addEventListener("orbitalcore", function () { if (near) mountCore(); });
  new IntersectionObserver(function (es) {
    var e = es[0];
    coreVisible = e.isIntersecting;
    if (e.intersectionRatio >= 0.45 && !seen) {
      seen = true; mountCore();
      if (core) core.replay();
      if (auto) { setTimeout(function () { if (auto) { show(0); startCycle(); } }, reduced ? 0 : 4200); }
    }
    if (!e.isIntersecting) seen = false;
  }, { threshold: [0, 0.45] }).observe(block);

  /* ---------------------------------------------------------------- Compounding */
  (function () {
    var list = document.getElementById("w-frames");
    var R = rng(42), N = 70, pts = [];
    // Clusters, one per Core colour; the first four pieces are far apart and unlinked.
    var CL = SRC.map(function (s, i) { var a = -Math.PI / 2 + i * (Math.PI * 2 / 8) + 0.3; return { c: s.c, x: 100 + Math.cos(a) * 52, y: 100 + Math.sin(a) * 52 }; });
    var firsts = [[46, 58], [150, 64], [64, 150], [140, 144]];
    for (var i = 0; i < N; i++) {
      var cl = i < 4 ? [0, 3, 5, 6][i] : Math.floor(R() * 8), C = CL[cl];
      var p = i < 4 ? { x: firsts[i][0], y: firsts[i][1] } : { x: C.x + (R() - 0.5) * 52, y: C.y + (R() - 0.5) * 52 };
      p.c = C.c; p.cl = cl; p.r = i < 4 ? 3.6 : 1.6 + R() * 1.8; pts.push(p);
    }
    function nearest(i, n, k, same) {
      var arr = [];
      for (var j = 0; j < n; j++) if (j !== i && (!same || pts[j].cl === pts[i].cl)) arr.push([Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y), j]);
      arr.sort(function (a, b) { return a[0] - b[0]; });
      return arr.slice(0, k).map(function (x) { return x[1]; });
    }
    var frames = list.querySelectorAll(".w-fr");
    var built = [];
    frames.forEach(function (fr, k) {
      var n = +fr.getAttribute("data-n");
      var svg = svgEl("svg", { viewBox: "0 0 200 200", "aria-hidden": "true", focusable: "false" }, fr);
      var ge = svgEl("g", {}, svg), gn = svgEl("g", { class: "n" }, svg);
      var seenE = {}, lines = [];
      var add = function (a, b) { var key = a < b ? a + "-" + b : b + "-" + a; if (seenE[key]) return; seenE[key] = 1; lines.push(svgEl("line", { class: "e", x1: pts[a].x, y1: pts[a].y, x2: pts[b].x, y2: pts[b].y }, ge)); };
      for (var i = 0; i < n; i++) {
        if (k === 1 && i >= 4 && R() < 0.75) nearest(i, n, 1).forEach(function (j) { add(i, j); });
        if (k === 2) nearest(i, n, R() < 0.5 ? 2 : 1).forEach(function (j) { add(i, j); });
        if (k === 3) nearest(i, n, 2).forEach(function (j) { add(i, j); });
      }
      if (k >= 2) for (var c = 0; c < (k === 2 ? 4 : 14); c++) { var a = Math.floor(R() * n), b = Math.floor(R() * n); if (pts[a].cl !== pts[b].cl) add(a, b); }
      var dots = [];
      for (var d = 0; d < n; d++) {
        var circ = svgEl("circle", { cx: pts[d].x, cy: pts[d].y, r: pts[d].r, fill: pts[d].c }, gn);
        if (!reduced && R() < 0.3) { circ.style.animation = "w-breathe " + (3 + R() * 3).toFixed(1) + "s ease-in-out " + (R() * 3).toFixed(1) + "s infinite"; }
        dots.push(circ);
      }
      built.push({ dots: dots, lines: lines });
    });
    var st = document.createElement("style");
    st.textContent = "@keyframes w-breathe{0%,100%{opacity:1}50%{opacity:.45}}";
    document.head.appendChild(st);
    if (reduced || !io) return;
    // Grow in sequence the first time the row is seen: pieces first, then the links between them.
    built.forEach(function (b) { b.dots.concat(b.lines).forEach(function (e) { e.classList.add("hid"); }); });
    new IntersectionObserver(function (es, obs) {
      if (!es[0].isIntersecting) return;
      obs.disconnect();
      built.forEach(function (b, k) {
        b.dots.forEach(function (d, i) { setTimeout(function () { d.classList.remove("hid"); }, k * 650 + i * 12); });
        b.lines.forEach(function (l, i) { setTimeout(function () { l.classList.remove("hid"); }, k * 650 + 260 + i * 8); });
      });
    }, { threshold: 0.3 }).observe(list);
  })();

  setLang(pickLang());
  window.OrbitalWhy = { setLang: setLang, languages: LANGS };
})();
