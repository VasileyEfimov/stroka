package svg

import "math"

// LabelPlacement выбирает место непосредственно на отрезке своей стрелки.
// Сначала проверяются середины горизонтальных отрезков, затем вертикальные;
// пересечения с узлами и уже размещенными подписями запрещены, если есть свободное место.
type LabelPlacement struct{ occupied [][4]float64 }

func (p *LabelPlacement) Avoid(x, y, width, height float64) {
	p.occupied = append(p.occupied, [4]float64{x, y, width, height})
}

func (p *LabelPlacement) Place(points [][2]float64, label string, x, y float64) (float64, float64) {
	if label == "" {
		return x, y
	}
	w, h := LabelSize(label)
	best := math.Inf(1)
	bx, by := x, y
	for i := 1; i < len(points); i++ {
		a, b := points[i-1], points[i]
		horizontal := a[1] == b[1]
		length := math.Abs(a[0]-b[0]) + math.Abs(a[1]-b[1])
		needed := h + 12
		if horizontal {
			needed = w + 16
		}
		for _, t := range []float64{.5, .25, .75, .1, .9} {
			cx, cy := a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t
			score := math.Abs(cx-x)*.01 + math.Abs(cy-y)*.01
			if !horizontal {
				score += 100
			}
			if length < needed {
				score += 1000 + needed - length
			}
			left, top := cx-w/2-6, cy-h/2-6
			if left < 24 || top < 24 {
				score += 10000000
			}
			for _, r := range p.occupied {
				if left < r[0]+r[2] && left+w+12 > r[0] && top < r[1]+r[3] && top+h+12 > r[1] {
					score += 100000
				}
			}
			if score < best {
				best = score
				bx, by = cx, cy
			}
		}
	}
	p.Avoid(bx-w/2-6, by-h/2-6, w+12, h+12)
	return bx, by
}
