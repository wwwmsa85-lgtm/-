<?php
// Собрать локальный сайт так же, как админка на хостинге: данные из js/data.js + seed-*.json → content.json → страницы
chdir(__DIR__ . '/..');   // запуск: ../.php82/php.exe tools/build-local.php (из папки site)
require 'api/_inc/lib.php';
require 'api/_inc/content.php';
$c = content_load();
$r = site_build($c);
echo "stories: ", count($c['stories']), ", extras: ";
foreach ($c['extras'] as $k => $v) echo "$k=", count($v), " ";
echo "\npages: ", $r['tales'], "\n";
