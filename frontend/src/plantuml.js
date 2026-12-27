import {t} from './i18n.js';
// Каталог ограничен синтаксисом локальных движков. Фрагменты ссылаются на имена
// из шаблона своего типа; новые объявления имеют отдельные имена для замены.
const diagram=body=>'@startuml\n'+body+'@enduml\n';
export const pumlGroups = [
 [t('Последовательности'),[
  ['diagram',t('Шаблон диаграммы'),diagram(`participant "${t('Клиент')}" as Alice
participant "${t('Сервис')}" as Bob
Alice -> Bob: ${t('Запрос')}
Bob --> Alice: ${t('Ответ')}
`)],
  ['participant',t('Участник'),`participant "${t('Участник')}" as NewParticipant
`],
  ['seq-actor',t('Актор'),`actor "${t('Пользователь')}" as NewActor
`],
  ['seq-database',t('База данных'),`database "${t('База данных')}" as NewDatabase
`],
  ['seq-queue',t('Очередь'),`queue "${t('Очередь')}" as NewQueue
`],
  ['seq-collections',t('Коллекция'),`collections "${t('Коллекция')}" as NewCollection
`],
  ['seq-color',t('Участник с цветом'),`participant "${t('Цветной участник')}" as ColoredParticipant #LightBlue
`],
  ['message',t('Сообщение'),`Alice -> Bob: ${t('Сообщение')}
`],
  ['seq-response',t('Ответ пунктиром'),`Bob --> Alice: ${t('Ответ')}
`],
  ['seq-async',t('Асинхронное сообщение'),`Alice ->> Bob: ${t('Событие')}
`],
  ['seq-lost',t('Потерянное сообщение'),`Alice -x Bob: ${t('Ошибка')}
`],
  ['seq-both',t('Двустороннее сообщение'),`Alice <-> Bob: ${t('Обмен')}
`],
  ['seq-self',t('Сообщение себе'),`Alice -> Alice: ${t('Обработка')}
`],
  ['seq-activation',t('Вызов с активацией'),`Alice -> Bob: ${t('Запрос')}
activate Bob
Bob --> Alice: ${t('Ответ')}
deactivate Bob
`],
  ['seq-number',t('Нумерация сообщений'),'autonumber\n'],
  ['seq-number-stop',t('Остановить нумерацию'),'autonumber stop\n'],
  ['seq-number-resume',t('Продолжить нумерацию'),'autonumber resume\n'],
  ['seq-divider',t('Разделитель этапов'),`== ${t('Новый этап')} ==
`],
  ['alt',t('Условие alt / else'),`alt ${t('Условие')}
Alice -> Bob: ${t('Запрос')}
else ${t('Иначе')}
Bob --> Alice: ${t('Ответ')}
end
`],
  ['seq-opt',t('Необязательный блок opt'),`opt ${t('Условие')}
Alice -> Bob: ${t('Сообщение')}
end
`],
  ['loop',t('Цикл loop'),`loop ${t('Повтор')}
Alice -> Bob: ${t('Сообщение')}
end
`],
  ['seq-group',t('Группа group'),`group ${t('Этап')}
Alice -> Bob: ${t('Сообщение')}
end
`],
  ['seq-color-group',t('Группа с цветным заголовком'),`group#gold ${t('Этап')}
Alice -> Bob: ${t('Сообщение')}
end
`],
  ['seq-delay',t('Пауза'),`...${t('Ожидание')}...
`],
  ['seq-par',t('Параллельный блок par'),`par ${t('Параллельные действия')}
Alice -> Bob: ${t('Задание')}
Bob -> Alice: ${t('Событие')}
end
`],
  ['seq-ref',t('Ссылка на взаимодействие ref'),`ref "${t('Вложенный сценарий')}" as Interaction
Alice -> Bob: ${t('Сообщение')}
end ref
`],
  ['seq-ref-over',t('Ссылка над участниками'),`ref over Alice, Bob: ${t('Подсценарий')}
`],
  ['note',t('Заметка справа'),`note right of Alice
  ${t('Заметка')}
end note
`],
  ['seq-note-left',t('Заметка слева'),`note left of Alice: ${t('Заметка')}
`],
  ['seq-note-over',t('Заметка над участниками'),`note over Alice, Bob
  ${t('Общая заметка')}
end note
`],
  ['seq-title',t('Заголовок'),`title ${t('Диаграмма последовательностей')}
`],
 ]],
 [t('Варианты использования'),[
  ['usecase-diagram',t('Шаблон диаграммы'),diagram(`left to right direction
actor "${t('Пользователь')}" as User
rectangle "${t('Система')}" {
 usecase "${t('Основной сценарий')}" as UC1
 usecase "${t('Проверка')}" as UC2
}
User --> UC1
UC1 ..> UC2: <<include>>
`)],
  ['usecase-actor',t('Актор'),`actor "${t('Новый пользователь')}" as NewActor
`],
  ['usecase-node',t('Вариант использования'),`usecase "${t('Новый сценарий')}" as NewUsecase
`],
  ['usecase-color',t('Вариант с цветом'),`usecase "${t('Цветной сценарий')}" as ColoredUsecase #LightGreen
`],
  ['usecase-boundary',t('Граница системы'),`rectangle "${t('Подсистема')}" {
 usecase "${t('Вложенный сценарий')}" as NestedUsecase
}
`],
  ['usecase-package',t('Пакет сценариев'),`package "${t('Пакет')}" {
 usecase "${t('Сценарий пакета')}" as PackageUsecase
}
`],
  ['usecase-link',t('Связь актора со сценарием'),`User --> UC1: ${t('Использует')}
`],
  ['usecase-association',t('Ассоциация'),`UC1 -- UC2: ${t('Связь')}
`],
  ['usecase-include',t('Включение include'),'UC1 ..> UC2: <<include>>\n'],
  ['usecase-extend',t('Расширение extend'),'UC2 ..> UC1: <<extend>>\n'],
  ['usecase-inherit',t('Обобщение'),'UC2 ..|> UC1\n'],
  ['usecase-lr',t('Слева направо'),'left to right direction\n'],
  ['usecase-tb',t('Сверху вниз'),'top to bottom direction\n'],
  ['usecase-title',t('Заголовок'),`title ${t('Варианты использования')}
`],
 ]],
 [t('Компоненты'),[
  ['component-diagram',t('Шаблон диаграммы'),diagram(`component "${t('Приложение')}" as A
component "${t('Сервис')}" as B
A --> B: ${t('Запрос')}
`)],
  ['component-node',t('Компонент'),`component "${t('Новый компонент')}" as NewComponent
`],
  ['component-short',t('Компонент в скобках'),`[${t('Компонент')}] as ShortComponent
`],
  ['component-nested',t('Составной компонент'),`component "${t('Подсистема')}" as Subsystem {
 component "${t('Модуль')}" as NestedComponent
}
`],
  ['component-interface',t('Интерфейс'),`interface "${t('Контракт')}" as NewInterface
`],
  ['component-package',t('Пакет'),`package "${t('Пакет')}" as NewPackage {
 component "${t('Модуль')}" as PackageComponent
}
`],
  ['component-service',t('Сервис'),`service "${t('Сервис')}" as NewService
`],
  ['component-database',t('База данных'),`database "${t('Хранилище')}" as NewDatabase
`],
  ['component-queue',t('Очередь'),`queue "${t('События')}" as NewQueue
`],
  ['component-collections',t('Коллекция'),`collections "${t('Коллекция')}" as NewCollection
`],
  ['component-container',t('Контейнер'),`container "${t('Контейнер')}" as NewContainer
`],
  ['component-color',t('Компонент с цветом'),`component "${t('Цветной компонент')}" as ColoredComponent #LightBlue
`],
  ['component-link',t('Направленная связь'),`A --> B: ${t('Вызов')}
`],
  ['component-dependency',t('Зависимость'),`A ..> B: ${t('Использует')}
`],
  ['component-association',t('Ассоциация'),`A -- B: ${t('Связь')}
`],
  ['component-title',t('Заголовок'),`title ${t('Компоненты')}
`],
 ]],
 [t('Развёртывание'),[
  ['deployment-diagram',t('Шаблон диаграммы'),diagram(`node "${t('Сервер приложений')}" as Server {
 component "${t('Приложение')}" as A
}
node "${t('Сервер данных')}" as DataServer {
 database "${t('База данных')}" as B
}
A --> B: SQL
`)],
  ['deployment-node',t('Узел'),`node "${t('Новый сервер')}" as NewNode
`],
  ['deployment-nested',t('Узел с компонентом'),`node "${t('Сервер')}" as NewServer {
 component "${t('Приложение')}" as DeployedApp
}
`],
  ['deployment-cluster',t('Вложенные узлы'),`node "${t('Кластер')}" as NewCluster {
 node "${t('Рабочий узел')}" as WorkerNode {
  component "${t('Процесс')}" as WorkerProcess
 }
}
`],
  ['deployment-container',t('Контейнер'),`container "${t('Контейнер')}" as DeployContainer
`],
  ['deployment-service',t('Сервис'),`service "${t('Сервис')}" as DeployService
`],
  ['deployment-database',t('База данных'),`database "${t('Данные')}" as DeployDatabase
`],
  ['deployment-collections',t('Коллекция'),`collections "${t('Коллекция')}" as DeployCollection
`],
  ['deployment-queue',t('Очередь'),`queue "${t('Очередь')}" as DeployQueue
`],
  ['deployment-interface',t('Интерфейс'),'interface "API" as DeployAPI\n'],
  ['deployment-color',t('Узел с цветом'),`node "${t('Цветной сервер')}" as ColoredNode #LightBlue
`],
  ['deployment-link',t('Сетевое соединение'),'A --> B: HTTPS\n'],
  ['deployment-dependency',t('Зависимость'),`A ..> B: ${t('Зависит от')}
`],
  ['deployment-association',t('Двустороннее соединение'),'A -- B: TCP\n'],
  ['deployment-title',t('Заголовок'),`title ${t('Развёртывание')}
`],
 ]],
 [t('Классы'),[
  ['class-diagram',t('Шаблон диаграммы'),diagram(`class A {
 +name: String
 +execute(): void
}
class B {
 -value: int
}
A --> B: ${t('Использует')}
`)],
  ['class-node',t('Класс'),'class NewClass\n'],
  ['class-body',t('Класс с полями и методами'),'class NewClassWithMembers {\n +name: String\n -value: int\n #update(): void\n +execute(): void\n}\n'],
  ['class-interface',t('Интерфейс'),'interface NewInterface {\n +execute(): void\n}\n'],
  ['class-enum',t('Перечисление'),'enum NewStatus {\n Draft\n Active\n Done\n}\n'],
  ['class-alias',t('Класс с русским названием'),`class "${t('Предметная сущность')}" as Entity
`],
  ['class-color',t('Класс с цветом'),'class ColoredClass #LightGreen\n'],
  ['class-association',t('Ассоциация'),`A -- B: ${t('Связь')}
`],
  ['class-directed',t('Направленная связь'),`A --> B: ${t('Использует')}
`],
  ['class-inherit',t('Наследование'),'A <|-- B\n'],
  ['class-realize',t('Реализация интерфейса'),'A <|.. B\n'],
  ['class-compose',t('Композиция'),`A *-- B: ${t('Содержит')}
`],
  ['class-aggregate',t('Агрегация'),`A o-- B: ${t('Объединяет')}
`],
  ['class-title',t('Заголовок'),`title ${t('Классы')}
`],
 ]],
 [t('Активности'),[
  ['activity-diagram',t('Шаблон диаграммы'),diagram(`start
:${t('Получить запрос')};
if (${t('Данные верны')}?) then (${t('да')})
 :${t('Обработать запрос')};
else (${t('нет')})
 :${t('Сообщить об ошибке')};
endif
stop
`)],
  ['activity-start',t('Начало'),'start\n'],
  ['activity-action',t('Действие'),`:${t('Новое действие')};
`],
  ['activity-multiline',t('Многострочное действие'),`:${t('Первая строка')}
${t('Вторая строка')};
`],
  ['activity-if',t('Условие с альтернативой'),`if (${t('Условие')}?) then (${t('да')})
 :${t('Действие')};
else (${t('нет')})
 :${t('Альтернатива')};
endif
`],
  ['activity-opt',t('Условие без альтернативы'),`if (${t('Условие')}?) then (${t('да')})
 :${t('Действие')};
endif
`],
  ['activity-fork',t('Параллельные ветки'),`fork
 :${t('Первая ветка')};
fork again
 :${t('Вторая ветка')};
end fork
`],
  ['activity-stop',t('Завершение'),'stop\n'],
  ['activity-end',t('Конец потока'),'end\n'],
  ['activity-detach',t('Отсоединение потока'),'detach\n'],
  ['activity-title',t('Заголовок'),`title ${t('Активности')}
`],
 ]],
 [t('Состояния'),[
  ['state-diagram',t('Шаблон диаграммы'),diagram(`state "${t('Черновик')}" as A
state "${t('Готово')}" as B
[*] --> A
A --> B: ${t('Подтвердить')}
B --> [*]
`)],
  ['state-hide-empty',t('Скрыть пустые описания'),'hide empty description\n'],
  ['state-node',t('Состояние'),'state NewState\n'],
  ['state-alias',t('Состояние с подписью'),`state "${t('Новое состояние')}" as NamedState
`],
  ['state-compound',t('Составное состояние'),`state "${t('Процесс')}" as Process {
 state "${t('Первый шаг')}" as StepOne
 state "${t('Второй шаг')}" as StepTwo
 [*] --> StepOne
 StepOne --> StepTwo: ${t('Далее')}
 StepTwo --> [*]
}
`],
  ['state-start',t('Начальная точка'),'[*] --> A\n'],
  ['state-end',t('Конечная точка'),'B --> [*]\n'],
  ['state-transition',t('Переход с событием'),`A --> B: ${t('Событие')} [${t('условие')}] / ${t('действие')}
`],
  ['state-dotted',t('Пунктирный переход'),`A ..> B: ${t('Событие')}
`],
  ['state-self',t('Переход в себя'),`A --> A: ${t('Повтор')}
`],
  ['state-back',t('Обратный переход'),`B --> A: ${t('Вернуть')}
`],
  ['state-note-left',t('Заметка слева'),`note left of A: ${t('Заметка')}
`],
  ['state-note-right',t('Заметка справа'),`note right of A: ${t('Заметка')}
`],
  ['state-note-top',t('Заметка сверху'),`note top of A: ${t('Заметка')}
`],
  ['state-note-bottom',t('Заметка снизу'),`note bottom of A
 ${t('Многострочная')}
 ${t('заметка')}
end note
`],
  ['state-title',t('Заголовок'),`title ${t('Состояния')}
`],
 ]],
 [t('Сущности / ER'),[
  ['entity-diagram',t('Шаблон ER-диаграммы'),diagram(`skinparam linetype ortho
entity "${t('Пользователи')}" as A {
 *id : BIGINT <<PK>>
 --
 email : VARCHAR(255)
}
entity "${t('Заявки')}" as B {
 *id : BIGINT <<PK>>
 --
 user_id : BIGINT <<FK>>
}
A ||--o{ B : "${t('создаёт')}"
`)],
  ['entity-node',t('Сущность'),'entity NewEntity\n'],
  ['entity-body',t('Сущность с полями'),`entity "${t('Новая сущность')}" as NewTable {
 *id : BIGINT <<PK>>
 --
 name : VARCHAR(255)
}
`],
  ['entity-color',t('Сущность с цветом'),'entity ColoredEntity #LightBlue\n'],
  ['entity-field',t('Необязательное поле'),' name : VARCHAR(255)\n'],
  ['entity-required',t('Обязательное поле'),' *name : TEXT\n'],
  ['entity-pk',t('Первичный ключ'),' *id : BIGINT <<PK>>\n'],
  ['entity-fk',t('Внешний ключ'),' parent_id : BIGINT <<FK>>\n'],
  ['entity-divider',t('Разделитель полей'),' --\n'],
  ['entity-one-one',t('Один к одному'),`A ||--|| B : "${t('связь')}"
`],
  ['entity-zero-one',t('Один к нулю или одному'),`A ||--o| B : "${t('необязательная связь')}"
`],
  ['entity-one-many',t('Один к одному или многим'),`A ||--|{ B : "${t('содержит')}"
`],
  ['entity-zero-many',t('Один к нулю или многим'),`A ||--o{ B : "${t('содержит')}"
`],
  ['entity-many-one',t('Многие к одному'),`B }|--|| A : "${t('ссылается')}"
`],
  ['entity-many-many',t('Многие ко многим'),`A }o--o{ B : "${t('связь')}"
`],
  ['entity-dashed',t('Пунктирная связь'),`A ||..o{ B : "${t('зависит')}"
`],
  ['entity-self',t('Связь с собой'),`A ||--o{ A : "${t('иерархия')}"
`],
  ['entity-ortho',t('Ортогональные линии'),'skinparam linetype ortho\n'],
  ['entity-title',t('Заголовок'),`title ${t('Модель данных')}
`],
 ]],
];
export const pumlTools=pumlGroups.flatMap(([,tools])=>tools);
// Вставка не сливает команду с предыдущей строкой и остается одним шагом отмены.
export function pumlEdit(source,start,end,id){
 const template=pumlTools.find(([key])=>key===id)?.[2];if(template===undefined)return null;
 const text=(start>0&&source[start-1]!=='\n'?'\n':'')+template;
 return {start,end,text,selectionStart:start+text.length,selectionEnd:start+text.length};
}
