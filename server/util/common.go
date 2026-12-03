package util

import "context"

func IfElse[T any](cond bool, a, b T) T {
	if cond {
		return a
	}
	return b
}

type Page struct {
	Page  int32
	Limit int32
}

func (p *Page) OffsetNum() int {
	page := int(p.Page)
	if page <= 1 {
		return 0
	}
	return (page - 1) * p.LimitNum()
}
func (p *Page) LimitNum() int {
	if p.Limit <= 0 {
		return 20
	}
	return int(p.Limit)
}
func (p *Page) PageNum() int {
	if p.Page <= 0 {
		return 1
	}
	return int(p.Page)
}

func PageGetAll[R any](ctx context.Context, limit int32, maxCircle int32, f func(ctx context.Context, offset, limit int32) (page []R, stop bool, err error)) (res []R, err error) {
	offset := int32(0)
	for range maxCircle {
		pageRes, stop, err := f(ctx, offset, limit)
		if err != nil {
			return nil, err
		}
		res = append(res, pageRes...)
		if len(pageRes) < int(limit) {
			return res, nil
		}
		if stop {
			return res, nil
		}
		offset += limit
	}
	return
}
