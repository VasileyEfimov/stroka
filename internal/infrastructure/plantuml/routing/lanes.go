// Package routing содержит геометрию полос без грамматики и моделей диаграмм.
package routing

// Lanes хранит занятые интервалы параллельных полос. Геометрия одинаково
// применима к горизонтальным и вертикальным участкам разных движков.
type Lanes [][][2]float64

// Claim выбирает первую свободную полосу, оставляя 12 px между интервалами.
// Повторное использование разрешено только без слияния участков.
func (b *Lanes) Claim(from, to float64) int {
	low, high := min(from, to), max(from, to)
	if high-low < .1 {
		return 0
	}
	for i, used := range *b {
		free := true
		for _, span := range used {
			if low < span[1]+12 && high > span[0]-12 {
				free = false
				break
			}
		}
		if free {
			(*b)[i] = append((*b)[i], [2]float64{low, high})
			return i
		}
	}
	*b = append(*b, [][2]float64{{low, high}})
	return len(*b) - 1
}
